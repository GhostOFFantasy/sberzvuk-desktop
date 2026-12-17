/* Кэшированные ноты и рецепторы «Синхронизации». Вся тяжёлая отрисовка
   выполняется один раз на вариант, а не для каждой ноты в каждом кадре. */
const SPRITE_WIDTH = 256;
const SPRITE_HEIGHT = 80;
const BODY_WIDTH = 220;
const BODY_HEIGHT = 42;

function channels(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(hex, target, amount) {
  const source = channels(hex);
  const other = channels(target);
  return source.map((value, index) => Math.round(value + (other[index] - value) * amount));
}

function rgba(parts, alpha = 1) { return `rgba(${parts.join(',')},${alpha})`; }

function rounded(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function makeNoteSprite(hex, hold, special) {
  const surface = document.createElement('canvas');
  surface.width = SPRITE_WIDTH;
  surface.height = SPRITE_HEIGHT;
  const context = surface.getContext('2d');
  const base = channels(hex);
  const light = mix(hex, '#ffffff', 0.48);
  const middle = mix(hex, '#ffffff', 0.12);
  const dark = mix(hex, '#07101d', 0.52);
  const bodyX = (SPRITE_WIDTH - BODY_WIDTH) / 2;
  const bodyY = 14;

  // Мягкий цветной ореол и глубокая нижняя грань. Всё это запечено в спрайт.
  context.save();
  context.shadowColor = rgba(base, special ? 0.8 : 0.5);
  context.shadowBlur = special ? 18 : 12;
  context.fillStyle = rgba(dark, 0.92);
  rounded(context, bodyX, bodyY + 5, BODY_WIDTH, BODY_HEIGHT, BODY_HEIGHT / 2);
  context.fill();
  context.restore();

  const body = context.createLinearGradient(0, bodyY, 0, bodyY + BODY_HEIGHT);
  body.addColorStop(0, rgba(light));
  body.addColorStop(0.38, rgba(middle));
  body.addColorStop(1, rgba(base));
  context.fillStyle = body;
  rounded(context, bodyX, bodyY, BODY_WIDTH, BODY_HEIGHT, BODY_HEIGHT / 2);
  context.fill();

  // Тёмный контур не даёт ноте исчезнуть на светлой LED-стене.
  context.strokeStyle = 'rgba(2,5,14,.82)';
  context.lineWidth = 3;
  rounded(context, bodyX, bodyY, BODY_WIDTH, BODY_HEIGHT, BODY_HEIGHT / 2);
  context.stroke();
  context.strokeStyle = special ? 'rgba(255,255,255,.95)' : rgba(light, 0.8);
  context.lineWidth = special ? 2 : 1.25;
  rounded(context, bodyX + 1.5, bodyY + 1.5, BODY_WIDTH - 3, BODY_HEIGHT - 3, (BODY_HEIGHT - 3) / 2);
  context.stroke();

  // Светлое ядро: форма видна даже на предельной скорости, цвет остаётся по краям.
  const core = context.createLinearGradient(0, bodyY + 8, 0, bodyY + 29);
  core.addColorStop(0, 'rgba(255,255,255,.96)');
  core.addColorStop(1, 'rgba(255,255,255,.52)');
  context.fillStyle = core;
  rounded(context, bodyX + 17, bodyY + 8, BODY_WIDTH - 34, 20, 10);
  context.fill();
  context.fillStyle = 'rgba(255,255,255,.72)';
  rounded(context, bodyX + 28, bodyY + 4, BODY_WIDTH - 56, 2.4, 1.2);
  context.fill();
  context.fillStyle = rgba(dark, 0.55);
  rounded(context, bodyX + 24, bodyY + BODY_HEIGHT - 6, BODY_WIDTH - 48, 2.4, 1.2);
  context.fill();

  if (hold) {
    // Три коротких риски — визуальный маркер удержания, не зависящий только от цвета.
    context.fillStyle = rgba(dark, 0.8);
    for (const offset of [-10, 0, 10]) rounded(context, SPRITE_WIDTH / 2 + offset - 2, bodyY + 12, 4, 12, 2), context.fill();
  }
  if (special) {
    // Overdrive-нота получает четырёхлучевую звезду вместо обычного ядра.
    const x = SPRITE_WIDTH / 2;
    const y = bodyY + 19;
    context.fillStyle = rgba(dark, 0.9);
    context.beginPath();
    context.moveTo(x, y - 10); context.lineTo(x + 3, y - 3); context.lineTo(x + 10, y);
    context.lineTo(x + 3, y + 3); context.lineTo(x, y + 10); context.lineTo(x - 3, y + 3);
    context.lineTo(x - 10, y); context.lineTo(x - 3, y - 3); context.closePath(); context.fill();
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.moveTo(x, y - 6); context.lineTo(x + 2, y - 2); context.lineTo(x + 6, y);
    context.lineTo(x + 2, y + 2); context.lineTo(x, y + 6); context.lineTo(x - 2, y + 2);
    context.lineTo(x - 6, y); context.lineTo(x - 2, y - 2); context.closePath(); context.fill();
  }
  return surface;
}

export function createNoteRenderer(colors) {
  const cache = new Map();
  function sprite(lane, hold, special) {
    const key = `${lane}:${hold ? 1 : 0}:${special ? 1 : 0}`;
    if (!cache.has(key)) cache.set(key, makeNoteSprite(special ? '#bceeff' : colors[lane], hold, special));
    return cache.get(key);
  }
  return function drawNote(context, { lane, x, y, width, height, hold = false, special = false }) {
    const scaleX = width / BODY_WIDTH;
    const scaleY = height / BODY_HEIGHT;
    // Центр тела в спрайте — y=35. Нижняя грань и ореол выходят за габариты ноты.
    context.drawImage(sprite(lane, hold, special), x - 128 * scaleX, y - 35 * scaleY, SPRITE_WIDTH * scaleX, SPRITE_HEIGHT * scaleY);
  };
}

export function drawPulseReceptor(context, { x, y, width, height, color, label, down, ready, bump, overdriving }) {
  const base = channels(color);
  const light = mix(color, '#ffffff', 0.42);
  const growX = 1 + bump * 0.11 + ready * 0.025 + (down ? 0.035 : 0);
  const growY = 1 + bump * 0.07 + ready * 0.015 - (down ? 0.18 : 0);
  const w = width * growX;
  const h = Math.max(6, height * growY);
  const cy = y + (down ? 2 : 0) - bump * 1.6;

  // Нижняя грань делает рецептор физической клавишей, а не плоской рамкой.
  context.fillStyle = 'rgba(2,4,12,.82)';
  rounded(context, x - w / 2, cy - h / 2 + 3, w, h, h / 2);
  context.fill();

  const fill = context.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  if (down) {
    fill.addColorStop(0, rgba(light));
    fill.addColorStop(0.5, rgba(base));
    fill.addColorStop(1, rgba(mix(color, '#07101d', 0.28)));
  } else {
    fill.addColorStop(0, 'rgba(27,34,52,.96)');
    fill.addColorStop(0.45, 'rgba(12,16,28,.94)');
    fill.addColorStop(1, 'rgba(6,9,18,.96)');
  }
  context.fillStyle = fill;
  rounded(context, x - w / 2, cy - h / 2, w, h, h / 2);
  context.fill();

  context.strokeStyle = overdriving ? '#ffe3a3' : down ? '#ffffff' : rgba(base, 0.92);
  context.lineWidth = down ? 2.2 : 1.5 + ready * 1.1 + bump * 0.6;
  rounded(context, x - w / 2, cy - h / 2, w, h, h / 2);
  context.stroke();
  context.strokeStyle = down ? 'rgba(255,255,255,.68)' : 'rgba(230,239,255,.16)';
  context.lineWidth = 1;
  rounded(context, x - w * 0.34, cy - h * 0.32, w * 0.68, Math.max(1.2, h * 0.14), 1);
  context.stroke();

  context.fillStyle = down ? 'rgba(5,9,17,.88)' : 'rgba(235,242,255,.82)';
  context.font = '700 11px Inter, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, x, cy + 0.5);
}
