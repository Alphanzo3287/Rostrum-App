// =====================================================================
// The Rostrum · netlify/functions/youtube-broadcast.ts
// POST { action, debateId, title?, description?, thumbnailUrl?, scheduledAt? }
// Actions:
//   create   → creates a YouTube liveBroadcast + liveStream, binds them,
//              stores in youtube_broadcasts, sets debate.youtube_stream_key.
//   go_live  → transitions the broadcast from ready → live.
//   end      → transitions broadcast to complete.
//   status   → returns current broadcast status.
//   reschedule → moves the broadcast's scheduledStartTime (host only).
//   disconnect → revokes Google token + removes youtube_tokens row.
// =====================================================================
import type { Handler } from '@netlify/functions';
import { supabaseAdmin, userFromToken } from '../../src/server/supabaseAdmin';
import { withCors } from '../../src/server/cors';

const CLIENT_ID     = process.env.GOOGLE_CLIENT_ID!;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET!;
const YT            = 'https://www.googleapis.com/youtube/v3';

const baseHandler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  const user = await userFromToken(event.headers.authorization || event.headers.Authorization);
  if (!user) return json(401, { error: 'invalid session' });

  let body: any = {};
  try { body = JSON.parse(event.body ?? '{}'); } catch {}
  const { action, debateId, title, description, thumbnailUrl, scheduledAt, privacy } = body;

  try {
    // ── Token helpers ────────────────────────────────────────────────
    const token = await getFreshToken(user.id);
    if (!token && action !== 'disconnect') {
      // Distinguish "never connected" from "connected but Google refused the
      // refresh" — the second needs a reconnect, and telling the user they
      // aren't connected while Settings says they are is a dead end.
      const { data: hasRow } = await supabaseAdmin
        .from('youtube_tokens').select('user_id').eq('user_id', user.id).maybeSingle();
      return json(403, {
        error: hasRow
          ? 'YouTube session expired — disconnect and reconnect YouTube in Settings'
          : 'YouTube not connected',
      });
    }

    const yt = (path: string, opts?: RequestInit) =>
      fetch(`${YT}${path}`, {
        ...opts,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(opts?.headers ?? {}) },
      }).then(r => r.json());

    // ── disconnect ───────────────────────────────────────────────────
    if (action === 'disconnect') {
      const { data } = await supabaseAdmin
        .from('youtube_tokens').select('access_token').eq('user_id', user.id).maybeSingle();
      if (data?.access_token) {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${data.access_token}`, { method: 'POST' });
      }
      await supabaseAdmin.from('youtube_tokens').delete().eq('user_id', user.id);
      return json(200, { disconnected: true });
    }

    // ── reschedule ────────────────────────────────────────────────────
    // Moves an existing broadcast's start time. YouTube's PATCH replaces the
    // whole snippet, so title/description MUST be re-sent from what we stored
    // or they'd be wiped. Only the debate's host may do this.
    if (action === 'reschedule') {
      if (!debateId || !scheduledAt) return json(400, { error: 'debateId and scheduledAt required' });

      const when = new Date(scheduledAt);
      if (isNaN(when.getTime()) || when.getTime() < Date.now()) {
        return json(400, { error: 'scheduledAt must be a valid future time' });
      }

      const { data: bc } = await supabaseAdmin
        .from('youtube_broadcasts')
        .select('broadcast_id, yt_title, yt_description, status')
        .eq('debate_id', debateId).maybeSingle();
      if (!bc) return json(404, { error: 'no broadcast for this debate' });
      if (bc.status === 'live' || bc.status === 'complete') {
        return json(409, { error: 'cannot reschedule a broadcast that is already live or finished' });
      }

      const upd = await yt('/liveBroadcasts?part=snippet', {
        method: 'PUT',
        body: JSON.stringify({
          id: bc.broadcast_id,
          snippet: {
            title: bc.yt_title,
            description: bc.yt_description ?? '',
            scheduledStartTime: when.toISOString(),
          },
        }),
      });
      if (upd.error) {
        console.error('reschedule PATCH rejected:', JSON.stringify(upd.error));
        return json(502, { error: upd.error?.message ?? 'YouTube rejected the new time' });
      }

      await supabaseAdmin.from('youtube_broadcasts')
        .update({ scheduled_at: when.toISOString(), updated_at: new Date().toISOString() })
        .eq('debate_id', debateId);

      return json(200, { rescheduled: true, scheduledAt: when.toISOString() });
    }

    // ── create ───────────────────────────────────────────────────────
    if (action === 'create') {
      if (!debateId || !title) return json(400, { error: 'debateId and title required' });

      // Map to YouTube's exact privacy values; default to unlisted (safe).
      const privacyStatus = ['public', 'unlisted', 'private'].includes(privacy)
        ? privacy : 'unlisted';

      const scheduledStartTime = scheduledAt
        ? new Date(scheduledAt).toISOString()
        : new Date(Date.now() + 60_000).toISOString();  // 1 min from now if not scheduled

      // 1. Create the broadcast
      const broadcast = await yt('/liveBroadcasts?part=snippet,status,contentDetails', {
        method: 'POST',
        body: JSON.stringify({
          snippet: {
            title, description: description ?? '',
            scheduledStartTime,
          },
          status:         { privacyStatus, selfDeclaredMadeForKids: false },
          contentDetails: { enableAutoStart: true, enableAutoStop: true, latencyPreference: 'low' },
        }),
      });
      if (!broadcast.id) return json(500, { error: broadcast.error?.message ?? 'broadcast create failed' });

      // 2. Create the live stream (RTMP ingestion point)
      const stream = await yt('/liveStreams?part=snippet,cdn', {
        method: 'POST',
        body: JSON.stringify({
          snippet: { title: `${title} · stream` },
          cdn: { frameRate: '30fps', ingestionType: 'rtmp', resolution: '1080p' },
        }),
      });
      if (!stream.id) return json(500, { error: 'liveStream create failed' });

      // 3. Bind stream to broadcast
      await yt(`/liveBroadcasts/bind?id=${broadcast.id}&part=id&streamId=${stream.id}`, { method: 'POST', body: '{}' });

      // 4. Optional thumbnail — see setThumbnailWithRetry. A freshly created
      // broadcast is often not yet processable, so a single immediate set
      // returns 404/processingFailure and silently no-ops. We retry with
      // backoff here, and again after go_live where the video always exists.
      if (thumbnailUrl) {
        await setThumbnailWithRetry(broadcast.id, thumbnailUrl, token!);
      }

      const rtmpUrl   = stream.cdn?.ingestionInfo?.ingestionAddress ?? '';
      const streamKey = stream.cdn?.ingestionInfo?.streamName ?? '';

      // 5. Store in DB + write to debate_secrets for LiveKit egress
      await supabaseAdmin.from('youtube_broadcasts').upsert({
        debate_id: debateId, broadcast_id: broadcast.id, stream_id: stream.id,
        rtmp_url: rtmpUrl, stream_key: streamKey, status: 'ready', privacy: privacyStatus,
        yt_title: title, yt_description: description ?? '',
        scheduled_at: scheduledAt ?? null, updated_at: new Date().toISOString(),
      }, { onConflict: 'debate_id' });

      // Write stream key into debate_secrets so LiveKit can pick it up
      await supabaseAdmin.from('debate_secrets')
        .upsert({ debate_id: debateId, youtube_stream_key: `${rtmpUrl}/${streamKey}` },
          { onConflict: 'debate_id' });

      return json(200, {
        broadcastId: broadcast.id, streamId: stream.id, rtmpUrl, streamKey,
        youtubeUrl: `https://studio.youtube.com/video/${broadcast.id}/livestreaming`,
      });
    }

    // ── go_live ──────────────────────────────────────────────────────
    if (action === 'go_live') {
      if (!debateId) return json(400, { error: 'debateId required' });
      const { data: bc } = await supabaseAdmin
        .from('youtube_broadcasts').select('broadcast_id').eq('debate_id', debateId).maybeSingle();
      if (!bc) return json(404, { error: 'no broadcast for this debate' });

      const result = await yt(
        `/liveBroadcasts/transition?broadcastStatus=live&id=${bc.broadcast_id}&part=status`,
        { method: 'POST', body: '{}' }
      );

      // Second chance at the thumbnail: by go-live the video is fully
      // processable, so a set that 404'd at create time will now stick.
      const { data: dbRow } = await supabaseAdmin
        .from('debates').select('thumbnail_url').eq('id', debateId).maybeSingle();
      if (dbRow?.thumbnail_url) {
        await setThumbnailWithRetry(bc.broadcast_id, dbRow.thumbnail_url, token!, 2);
      }
      // YouTube returns an error object if the stream isn't ready (no data
      // arriving yet) or the broadcast is in the wrong state. Surface it so
      // the client can retry rather than falsely showing "live".
      if (result.error) {
        const reason = result.error?.errors?.[0]?.reason ?? result.error?.message ?? 'transition_failed';
        console.error('go_live transition rejected:', JSON.stringify(result.error));
        return json(409, { error: `YouTube rejected go-live: ${reason}`, reason });
      }
      const lifeStatus = result.status?.lifeCycleStatus;
      await supabaseAdmin.from('youtube_broadcasts')
        .update({ status: 'live', updated_at: new Date().toISOString() }).eq('debate_id', debateId);
      return json(200, { status: 'live', lifeCycleStatus: lifeStatus });
    }

    // ── end ──────────────────────────────────────────────────────────
    if (action === 'end') {
      if (!debateId) return json(400, { error: 'debateId required' });
      const { data: bc } = await supabaseAdmin
        .from('youtube_broadcasts').select('broadcast_id').eq('debate_id', debateId).maybeSingle();
      if (bc) {
        await yt(`/liveBroadcasts/transition?broadcastStatus=complete&id=${bc.broadcast_id}&part=status`, { method: 'POST', body: '{}' });
        await supabaseAdmin.from('youtube_broadcasts')
          .update({ status: 'complete', updated_at: new Date().toISOString() }).eq('debate_id', debateId);
      }
      return json(200, { status: 'complete' });
    }

    // ── status ───────────────────────────────────────────────────────
    if (action === 'status') {
      if (!debateId) return json(400, { error: 'debateId required' });
      const { data: bc } = await supabaseAdmin
        .from('youtube_broadcasts').select('*').eq('debate_id', debateId).maybeSingle();
      return json(200, bc ?? { status: 'none' });
    }

    return json(400, { error: 'unknown action' });

  } catch (err: any) {
    console.error('youtube-broadcast error:', err);
    return json(500, { error: err?.message ?? 'internal error' });
  }
};

// ── Token management: refresh if expired ────────────────────────────────
async function getFreshToken(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from('youtube_tokens').select('access_token,refresh_token,expires_at').eq('user_id', userId).maybeSingle();
  if (!data) return null;

  // If token still valid (with 2-min buffer), return it directly.
  if (new Date(data.expires_at).getTime() - Date.now() > 120_000) return data.access_token;

  // Refresh
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: data.refresh_token,
      client_id:     CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type:    'refresh_token',
    }),
  });
  const tokens = await res.json();
  if (!tokens.access_token) {
    // Surface WHY Google refused — this was previously swallowed, making
    // every refresh failure look like "not connected" with no trace.
    console.error('youtube: token refresh failed', {
      userId, error: tokens.error, description: tokens.error_description,
    });
    // invalid_grant = the refresh token itself is dead (revoked, or expired
    // by Google's 7-day limit for OAuth apps in Testing mode). The row is
    // unusable; delete it so the UI honestly shows "not connected" instead
    // of a connected-looking Settings page over a broken stream button.
    if (tokens.error === 'invalid_grant') {
      await supabaseAdmin.from('youtube_tokens').delete().eq('user_id', userId);
    }
    return null;
  }

  const expiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString();
  await supabaseAdmin.from('youtube_tokens').update({
    access_token: tokens.access_token,
    expires_at:   expiresAt,
    updated_at:   new Date().toISOString(),
  }).eq('user_id', userId);

  return tokens.access_token;
}

/** Set a broadcast thumbnail, retrying while YouTube reports the video is
 *  still processing. Best-effort: a bad image or an unverified channel must
 *  never sink the broadcast, but every failure is logged with YouTube's
 *  actual reason so it is diagnosable. */
async function setThumbnailWithRetry(videoId: string, thumbnailUrl: string, token: string, attempts = 4) {
  const LIMIT = 2_000_000;  // YouTube's hard 2MB thumbnail ceiling
  let imgBuf: ArrayBuffer; let contentType: string;
  try {
    let imgRes = await fetch(thumbnailUrl);
    if (!imgRes.ok) { console.warn('youtube: thumbnail source fetch failed', imgRes.status, thumbnailUrl); return; }
    imgBuf = await imgRes.arrayBuffer();
    contentType = imgRes.headers.get('content-type') ?? 'image/jpeg';

    // Over the limit? Re-fetch through Supabase's on-the-fly image transform,
    // which downscales to <=1280x720 JPEG at quality 75 — comfortably under
    // 2MB for any normal cover. This is why covers of any reasonable size
    // "just work" instead of being silently dropped for being a few 100KB
    // too big (the exact failure that left every broadcast on the channel
    // fallback image).
    if (imgBuf.byteLength > LIMIT) {
      const transformed = thumbnailUrl.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/')
        + (thumbnailUrl.includes('?') ? '&' : '?') + 'width=1280&height=720&resize=contain&quality=75&format=origin';
      try {
        const tRes = await fetch(transformed);
        if (tRes.ok) {
          const tBuf = await tRes.arrayBuffer();
          if (tBuf.byteLength <= LIMIT) {
            imgBuf = tBuf;
            contentType = tRes.headers.get('content-type') ?? 'image/jpeg';
            console.log('youtube: downscaled oversized thumbnail', { from: (imgBuf as ArrayBuffer).byteLength, to: tBuf.byteLength });
          }
        } else {
          // Transform add-on likely not enabled on this project. Fall through
          // to the size check below, which logs a clear, actionable reason.
          console.warn('youtube: image transform unavailable', tRes.status);
        }
      } catch (err: any) {
        console.warn('youtube: image transform threw', err?.message);
      }
    }

    if (imgBuf.byteLength > LIMIT) {
      console.warn('youtube: thumbnail still over 2MB after transform attempt — upload a smaller cover', imgBuf.byteLength);
      return;
    }
  } catch (err: any) {
    console.warn('youtube: thumbnail source fetch threw', err?.message); return;
  }

  for (let i = 0; i < attempts; i++) {
    try {
      const setRes = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': contentType },
        body: imgBuf,
      });
      if (setRes.ok) { console.log('youtube: thumbnail set', { videoId, attempt: i + 1 }); return; }

      const body = await setRes.json().catch(() => ({}));
      const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.message ?? String(setRes.status);

      // Retry only the transient "still processing" case. 403 (unverified
      // channel) and 400 (bad image) will never resolve on retry — log once
      // and stop rather than burning the function's time budget.
      const transient = setRes.status === 404 || /processingFailure|uploadLimitExceeded|backendError/i.test(reason);
      console.warn('youtube: thumbnail rejected', setRes.status, reason, transient ? '(will retry)' : '(giving up)');
      if (!transient) return;
    } catch (err: any) {
      console.warn('youtube: thumbnail set threw', err?.message);
    }
    await new Promise(r => setTimeout(r, 2500 * (i + 1)));  // 2.5s, 5s, 7.5s …
  }
  console.warn('youtube: thumbnail never accepted after retries', { videoId });
}

function json(statusCode: number, body: unknown) {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export const handler = withCors(baseHandler);
