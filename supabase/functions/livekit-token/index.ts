// Edge Function Supabase : émet un vrai token LiveKit signé.
// Déploiement :
//   supabase secrets set LIVEKIT_API_KEY=xxx LIVEKIT_API_SECRET=yyy
//   supabase functions deploy livekit-token
// (clé/secret = LiveKit Cloud > Settings > Keys, projet meetly-zqdxrgyl)
import { AccessToken } from 'npm:livekit-server-sdk@2';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { room } = await req.json();
    if (typeof room !== 'string' || !/^[\w-]{3,100}$/.test(room)) return json({ error: 'invalid room' }, 400);

    const { data: session, error: sessionError } = await supabase
      .from('call_sessions')
      .select('id, initiated_by, status, call_type, conversation_id')
      .eq('room_name', room)
      .maybeSingle();
    if (sessionError || !session) return json({ error: 'call_not_available' }, 404);

    let canPublish = true;
    if (session.call_type === 'live') {
      if (session.status !== 'started') return json({ error: 'live_not_available' }, 404);
      canPublish = session.initiated_by === user.id;
    } else {
      if (!['audio', 'video'].includes(session.call_type)) return json({ error: 'invalid_call_type' }, 400);
      if (!['ringing', 'accepted', 'connected'].includes(session.status)) {
        return json({ error: 'call_not_available' }, 404);
      }
      // Vérifier l'appartenance pour les deux côtés, y compris l'initiateur :
      // ne jamais émettre de jeton pour une conversation dont l'utilisateur
      // n'est pas membre, même si une ligne call_sessions existe.
      if (!session.conversation_id) return json({ error: 'forbidden' }, 403);
      const { data: membership, error: membershipError } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', session.conversation_id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (membershipError || !membership) return json({ error: 'forbidden' }, 403);
      canPublish = session.initiated_by === user.id;
    }

    const at = new AccessToken(Deno.env.get('LIVEKIT_API_KEY')!, Deno.env.get('LIVEKIT_API_SECRET')!, {
      identity: user.id,
      ttl: '2h',
    });
    at.addGrant({ room, roomJoin: true, canPublish, canSubscribe: true, canPublishData: canPublish });

    return json({ token: await at.toJwt(), room, identity: user.id, canPublish });
  } catch (error) {
    return json({ error: String(error?.message ?? error) }, 500);
  }
});
