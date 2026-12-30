const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let signup = false;
let recovering = false;

function notify(text) {
  $('message').textContent = text;
  $('message').classList.remove('hidden');
}

function setMode(value) {
  signup = value;
  $('title').textContent = signup ? 'Créer un compte' : 'Connexion';
  $('submitBtn').textContent = signup ? 'Créer mon compte' : 'Se connecter';
  $('switchBtn').textContent = signup ? "J'ai déjà un compte" : 'Créer un compte';
  $('profileFields').classList.toggle('hidden', !signup);
  $('forgotBtn').classList.toggle('hidden', signup);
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
  if (error) return notify(error.message);
  if (!data.session) return notify('Confirme ton email, puis connecte-toi.');
  if (signup) {
    const saved = await db.from('profiles').upsert({ id: data.user.id, ...profile });
    if (saved.error) return notify(saved.error.message);
  }
  location.href = 'index.html';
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
  if (!email) return notify('Saisis ton email, puis clique de nouveau.');
  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: new URL('connexion.html', location.href).href
  });
  notify(error ? error.message : 'Si un compte existe, un email vient de partir.');
});

$('recoveryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { error } = await db.auth.updateUser({ password: $('newPassword').value });
  if (error) return notify(error.message);
  location.href = 'index.html';
});

if (location.search === '?creer') setMode(true);
showSession();