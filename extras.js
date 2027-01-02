// Sauvegarde et affiche à QR code
function csvFile(name, rows) {
  const cell = (value) => {
    const text = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  download(name, new Blob([`\ufeff${rows.map((r) => r.map(cell).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
}

function download(name, blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

async function backup() {
  await loadAdmin();
  const day = new Date().toISOString().slice(0, 10);
  const date = (value) => new Date(value).toLocaleDateString('fr-FR');
  csvFile(`commandes ${day}.csv`, [
    ['Date', 'Client', 'Numéro', 'Lieu', 'Articles', 'Total', 'Payé', 'Reste', 'État'],
    ...orders.map((o) => [date(o.created_at), o.customer_name, o.phone, o.room, itemsText(o), o.total, o.amount_paid, o.total - o.amount_paid, o.status])
  ]);
  csvFile(`dettes ${day}.csv`, [
    ['Personne', 'Numéro', 'Doit en F'],
    ...peopleList().filter((p) => p.due > 0).map((p) => [p.name, p.phone, p.due])
  ]);
  notify('Deux fichiers téléchargés : commandes et dettes.');
}

const loadImage = (src) => new Promise((resolve) => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

async function poster() {
  await document.fonts.load('84px Yellowtail').catch(() => {});
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1520;
  const pen = canvas.getContext('2d');
  const write = (text, y, font, color) => {
    pen.font = font;
    pen.fillStyle = color;
    pen.textAlign = 'center';
    pen.fillText(text, 540, y, 960);
  };
  const background = pen.createLinearGradient(0, 0, 1080, 1520);
  background.addColorStop(0, '#2f2142');
  background.addColorStop(0.55, '#6d2a86');
  background.addColorStop(1, '#8d2f6b');
  pen.fillStyle = background;
  pen.fillRect(0, 0, 1080, 1520);
  pen.strokeStyle = '#e3b95b';
  pen.lineWidth = 8;
  pen.strokeRect(36, 36, 1008, 1448);

  const logo = settings.logo_url ? await loadImage(settings.logo_url) : null;
  if (logo) {
    const side = Math.min(logo.width, logo.height);
    pen.save();
    pen.beginPath();
    pen.arc(540, 200, 110, 0, Math.PI * 2);
    pen.clip();
    pen.drawImage(logo, (logo.width - side) / 2, (logo.height - side) / 2, side, side, 430, 90, 220, 220);
    pen.restore();
  }
  write('Norel', 425, '150px Yellowtail, cursive', '#f0cd7c');
  write($('tagline').textContent, 488, '40px "Plus Jakarta Sans", sans-serif', '#f0cd7c');

  const address = `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
  const code = qrcode(0, 'M');
  code.addData(address);
  code.make();
  const count = code.getModuleCount();
  const cell = Math.floor(600 / count);
  const size = cell * count;
  const left = (1080 - size) / 2;
  pen.fillStyle = '#ffffff';
  pen.fillRect(left - 40, 560, size + 80, size + 80);
  pen.fillStyle = '#2f2142';
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (code.isDark(row, column)) pen.fillRect(left + column * cell, 600 + row * cell, cell, cell);
    }
  }
  write('Scanne et précommande', 600 + size + 140, '600 62px "Playfair Display", serif', '#fffaf1');
  write(address.replace(/^https?:\/\//, '').replace(/\/$/, ''), 600 + size + 210, '34px "Plus Jakarta Sans", sans-serif', '#f0cd7c');
  canvas.toBlob((blob) => download('affiche Norel.png', blob));
  if (/^(localhost|127\.)/.test(location.hostname) || location.protocol === 'file:') {
    notify('Attention : télécharge l\'affiche depuis le site en ligne, sinon le code ne marchera pas.', true);
  }
}

$('backupBtn').addEventListener('click', backup);
$('posterBtn').addEventListener('click', poster);