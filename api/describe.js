// Description d'un article à partir de sa photo. Réservé à l'admin.
// Variables à créer dans Vercel : GEMINI_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY
const TONES = ['chaleureux', 'élégant', 'joyeux', 'direct', 'poétique mais simple'];

async function isAdmin(authorization) {
  const answer = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY, authorization, 'content-type': 'application/json' },
    body: '{}'
  });
  return answer.ok && (await answer.json()) === true;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode refusée' });
  const { GEMINI_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, GEMINI_MODEL } = process.env;
  if (!GEMINI_API_KEY || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return res.status(503).json({ error: 'L\'IA n\'est pas encore configurée dans Vercel.' });
  }
  try {
    const authorization = req.headers.authorization ?? '';
    if (!authorization.startsWith('Bearer ') || !(await isAdmin(authorization))) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    const { image, name } = req.body ?? {};
    if (typeof image !== 'string' || image.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)) {
      return res.status(400).json({ error: 'Photo invalide' });
    }
    const tone = TONES[Math.floor(Math.random() * TONES.length)];
    const prompt = [
      'Tu écris la fiche d\'un article vendu par une petite boutique à Lomé. Regarde la photo.',
      `Nom donné par la vendeuse : ${String(name || 'non précisé').slice(0, 60)}.`,
      `Ton ${tone}, en français, en tutoyant. Parle de ce qu'on voit vraiment : forme, couleurs, usage.`,
      'N\'invente ni matière, ni taille, ni origine. Ne dis jamais que c\'est fait main.',
      'Aucune allusion à une fête, à une religion ou à une école. Aucun emoji.',
      'Réponds en JSON : {"name": "nom court", "hook": "accroche de 60 caractères maximum", "description": "2 ou 3 phrases"}'
    ].join('\n');
    const answer = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL || 'gemini-flash-latest'}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: image } }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 1 }
      })
    });
    if (!answer.ok) {
      console.error(answer.status, await answer.text());
      return res.status(502).json({ error: 'L\'IA ne répond pas pour le moment.' });
    }
    const data = await answer.json();
    const found = JSON.parse(data.candidates[0].content.parts.map((part) => part.text ?? '').join(''));
    return res.status(200).json({
      name: String(found.name ?? '').slice(0, 60),
      hook: String(found.hook ?? '').slice(0, 80),
      description: String(found.description ?? '').slice(0, 400)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'La description n\'a pas pu être écrite.' });
  }
};