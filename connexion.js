const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let signup = false;
let recovering = false;

const ERRORS = [
  [/invalid login/i, 'Email ou mot de passe incorrect.'],
  [/already registered/i, 'Un compte existe déjà avec cet email.'],
  [/not confirmed/i, 'Confirme d\'abord ton email : regarde ta boîte mail.'],
  [/invalid.*email|validate email/i, 'Cet email n\'est pas valide.'],
  [/password/i, 'Mot de passe refusé : au moins 8 caractères, différent de l\'ancien et pas trop simple.'],
  [/rate limit|too many|seconds/i, 'Trop d\'essais. Attends quelques minutes.']
];

function notify(text, failed = false) {
  const box = $(recovering ? 'recoveryMessage' : 'message');
  box.textContent = failed ? ERRORS.find(([pattern]) => pattern.test(text))?.[1] ?? text : text;
  box.className = failed ? 'alert error' : 'alert';
  box.scrollIntoView({ block: 'center' });
}

function setMode(value) {
  signup = value;
  $('title').textContent = signup ? 'Créer un compte' : 'Connexion';
  $('submitBtn').textContent = signup ? 'Créer mon compte' : 'Se connecter';
  $('switchBtn').textContent = signup ? "J'ai déjà un compte" : 'Créer un compte';
  $('profileFields').classList.toggle('hidden', !signup);
  $('forgotBtn').classList.toggle('hidden', signup);
  $('confirmBox').classList.toggle('hidden', !signup);
  $('confirm').required = signup;
  $('message').classList.add('hidden');
  $('firstName').required = signup;
  $('room').required = false;
  $('otherRoom').required = signup && $('room').value === 'other';
  $('password').minLength = signup ? 8 : 0;
  $('password').autocomplete = signup ? 'new-password' : 'current-password';
}

async function showSession() {
  const user = (await db.auth.getSession()).data.session?.user;
  if (recovering) return;
  $('authForm').classList.toggle('hidden', !!user);
  $('session').classList.toggle('hidden', !user);
  if (!user) return;
  $('who').textContent = user.email;
  const { data } = await db.rpc('is_admin');
  $('adminLink').classList.toggle('hidden', !data);
}

$('authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (signup && $('password').value !== $('confirm').value) return notify('Les deux mots de passe sont différents.', true);
  $('submitBtn').disabled = true;
  const email = $('email').value;
  const password = $('password').value;
  const profile = {
    first_name: $('firstName').value.trim(),
    room: $('room').value === 'other' ? $('otherRoom').value.trim() : $('room').value,
    phone: $('phone').value.trim() || null,
    address: $('home').value.trim() || null
  };
  const { data, error } = signup
    ? await db.auth.signUp({ email, password, options: { data: profile } })
    : await db.auth.signInWithPassword({ email, password });
  $('submitBtn').disabled = false;
  if (error) return notify(error.message, true);
  if (!data.session) return notify('Confirme ton email, puis connecte-toi.');
  if (signup) {
    const saved = await db.from('profiles').upsert({ id: data.user.id, ...profile });
    if (saved.error) return notify(saved.error.message, true);
  }
  location.href = signup ? 'index.html?bienvenue' : 'index.html';
});

$('room').innerHTML = '<option value="">Aucune salle</option>'
  + ROOMS.map((room) => `<option>${room}</option>`).join('')
  + '<option value="other">Autre salle</option>';

$('room').addEventListener('change', () => {
  const other = $('room').value === 'other';
  $('otherRoom').classList.toggle('hidden', !other);
  $('otherRoom').required = signup && other;
});

$('switchBtn').addEventListener('click', () => setMode(!signup));
$('logoutBtn').addEventListener('click', async () => {
  await db.auth.signOut();
  await showSession();
});

db.auth.onAuthStateChange((event) => {
  if (event !== 'PASSWORD_RECOVERY') return;
  recovering = true;
  $('authForm').classList.add('hidden');
  $('session').classList.add('hidden');
  $('recoveryForm').classList.remove('hidden');
});

$('forgotBtn').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) return notify('Saisis ton email, puis clique de nouveau.', true);
  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: new URL('connexion.html', location.href).href
  });
  notify(error ? error.message : 'Si un compte existe, un email vient de partir.', !!error);
});

$('recoveryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if ($('newPassword').value !== $('newConfirm').value) return notify('Les deux mots de passe sont différents.', true);
  const { error } = await db.auth.updateUser({ password: $('newPassword').value });
  if (error) return notify(error.message, true);
  location.href = 'index.html';
});

const sponsor = new URLSearchParams(location.search).get('parrain');
if (/^[0-9a-f]{8}$/.test(sponsor ?? '')) localStorage.setItem('parrain', sponsor);
if (location.search === '?creer' || sponsor) setMode(true);
showSession();

document.addEventListener('change', (event) => {
  if (!('reveal' in event.target.dataset)) return;
  const type = event.target.checked ? 'text' : 'password';
  event.target.closest('form').querySelectorAll('[autocomplete$="password"]').forEach((input) => { input.type = type; });
});