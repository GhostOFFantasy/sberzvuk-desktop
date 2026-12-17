/* 3D-сцена «Синхронизации»: зал со сценой, LED-стена со спектром, прожекторы и толпа.
   Рисуется на отдельном WebGL-холсте позади панели с нотами. Модуль ленивый — подключается,
   только когда открыта «Синхронизация». При любой ошибке создания сцена отключается,
   и приложение рисует прежний 2D-фон. */
import * as THREE from './vendor/three.module.min.js';

const MINT = 0xace8d0;
const LILAC = 0xbcb2f4;
const PINK = 0xf3b8cf;
const AMBER = 0xf2cf8b;
const BANDS = 14;
const BEAM_LENGTH = 13;
const hash = (seed) => { const value = Math.sin(seed * 12.9898) * 43758.5453; return value - Math.floor(value); };

// Свои шейдеры пишут линейный цвет, поэтому в конце каждого — конвертация в цветовое
// пространство вывода: без неё картинка выходит тусклой и серой.
const WALL_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WALL_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uEnergy;
uniform float uOverdrive;
uniform float uBands[${BANDS}];
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;

float bandAt(float x) {
  float f = clamp(x, 0.0, 0.9999) * ${(BANDS - 1).toFixed(1)};
  int index = int(floor(f));
  float t = fract(f);
  float a = 0.0;
  float b = 0.0;
  for (int k = 0; k < ${BANDS}; k++) {
    if (k == index) a = uBands[k];
    if (k == index + 1) b = uBands[k];
  }
  return mix(a, b, t);
}

void main() {
  vec2 uv = vUv;
  float columns = 28.0;
  float center = (floor(uv.x * columns) + 0.5) / columns;
  float local = fract(uv.x * columns);
  float level = bandAt(center);
  float gap = smoothstep(0.0, 0.1, local) * smoothstep(1.0, 0.9, local);
  float height = level * 0.78 + 0.035;
  float lit = smoothstep(height + 0.012, height - 0.012, uv.y) * gap;
  vec3 base = mix(uColorA, uColorB, uv.x);
  vec3 color = base * lit * (0.28 + 0.72 * level);
  // Светлая кромка на вершине столбика: уровень читается сразу, без лесенки.
  float cap = smoothstep(0.03, 0.0, abs(uv.y - height)) * gap * step(0.06, level);
  color += mix(base, vec3(1.0), 0.55) * cap * 0.5;
  color += base * 0.035 * (1.0 - uv.y);
  float wave = 0.5 + 0.5 * sin(uv.x * 9.0 + uTime * 1.4);
  color += uColorC * wave * 0.035 * (1.0 - uv.y);
  color *= 0.95 + 0.05 * sin(uv.y * 70.0);
  color += vec3(1.0, 0.82, 0.55) * uOverdrive * 0.07 * (1.0 - uv.y);
  float edge = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x);
  // Мягкое сжатие светов: в Overdrive столбики не выгорают в белое и держат цвет.
  color *= (0.5 + uEnergy * 0.6) * edge;
  gl_FragColor = vec4(color / (1.0 + color * 0.38), 1.0);
  #include <colorspace_fragment>
}`;

const HAZE_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform float uEnergy;
uniform float uOverdrive;
uniform vec3 uColorA;
uniform vec3 uColorB;
void main() {
  vec2 d = (vUv - vec2(0.5, 0.42)) * vec2(1.0, 1.35);
  float glow = exp(-dot(d, d) * 7.0);
  vec3 color = mix(uColorA, uColorB, vUv.x) * glow * (0.04 + uEnergy * 0.1);
  color += vec3(1.0, 0.78, 0.45) * glow * uOverdrive * 0.05;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

// Луч прожектора: мягкие края по углу к камере и затухание к дальнему концу.
// Так конус читается объёмом света, а не плоским клином.
const BEAM_VERTEX = `
varying vec3 vNormalView;
varying vec3 vViewPos;
varying float vAlong;
void main() {
  vAlong = clamp(-position.y / ${BEAM_LENGTH.toFixed(1)}, 0.0, 1.0);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;

const BEAM_FRAGMENT = `
precision highp float;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying float vAlong;
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  float facing = abs(dot(normalize(vNormalView), normalize(-vViewPos)));
  float soft = pow(facing, 1.7);
  float falloff = pow(1.0 - vAlong, 1.35) * smoothstep(0.0, 0.05, vAlong);
  gl_FragColor = vec4(uColor, soft * falloff * uOpacity);
  #include <colorspace_fragment>
}`;

// Толпа: тёмные силуэты с контурным светом от сцены — иначе чёрное на чёрном.
const CROWD_VERTEX = `
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  #ifdef USE_INSTANCING
    mat4 transform = modelViewMatrix * instanceMatrix;
  #else
    mat4 transform = modelViewMatrix;
  #endif
  vec4 mv = transform * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vNormalView = normalize(mat3(transform) * normal);
  gl_Position = projectionMatrix * mv;
}`;

const CROWD_FRAGMENT = `
precision highp float;
varying vec3 vNormalView;
varying vec3 vViewPos;
uniform vec3 uRimA;
uniform vec3 uRimB;
uniform float uEnergy;
void main() {
  float facing = clamp(dot(normalize(vNormalView), normalize(-vViewPos)), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 rimColor = mix(uRimA, uRimB, 0.5 + 0.5 * sin(vViewPos.x * 0.16));
  vec3 color = vec3(0.008, 0.011, 0.022) + rimColor * rim * (0.05 + uEnergy * 0.16);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

// Круглое мягкое пятно для светящихся палочек и ламп: без него точки рисуются квадратами.
function glowTexture() {
  const size = 64;
  const surface = document.createElement('canvas');
  surface.width = size; surface.height = size;
  const painter = surface.getContext('2d');
  const gradient = painter.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.28, 'rgba(255,255,255,.62)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  painter.fillStyle = gradient;
  painter.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createStage3D(canvas, options = {}) {
  const eco = Boolean(options.eco);
  // Сглаживаем повышенным разрешением холста: холодный MSAA-кадр в WebView2
  // заметно дороже, а геометрия сцены не требует мультисэмплинга.
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setClearColor(0x05060d, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060813, 0.03);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 220);
  camera.position.set(0, 3.1, 13.5);
  camera.lookAt(0, 4.4, -4);
  scene.add(new THREE.AmbientLight(0x8ea2d8, 0.5));
  const key = new THREE.DirectionalLight(0xdfe8ff, 0.9);
  key.position.set(0, 9, -12);
  scene.add(key);

  // Пол и помост сцены.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 90), new THREE.MeshStandardMaterial({ color: 0x0a0d18, roughness: 0.92, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(32, 1.2, 7), new THREE.MeshStandardMaterial({ color: 0x0d111f, roughness: 0.85 }));
  deck.position.set(0, 0.6, -8);
  scene.add(deck);
  // Световая кромка по переднему краю помоста: без неё он читается чёрной полосой.
  const edge = new THREE.Mesh(new THREE.PlaneGeometry(32, 0.16), new THREE.MeshBasicMaterial({ color: 0x9fe6d0, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  edge.position.set(0, 1.16, -4.46);
  scene.add(edge);

  // LED-стена: шейдер рисует эквалайзер из полос спектра.
  const wallMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uOverdrive: { value: 0 },
      uBands: { value: new Float32Array(BANDS) },
      uColorA: { value: new THREE.Color(MINT) },
      uColorB: { value: new THREE.Color(LILAC) },
      uColorC: { value: new THREE.Color(PINK) },
    },
    vertexShader: WALL_VERTEX,
    fragmentShader: WALL_FRAGMENT,
  });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(27, 9.5), wallMaterial);
  wall.position.set(0, 6.4, -10.5);
  scene.add(wall);

  // Дымка перед стеной: дешёвая замена свечению, которого нет в сборке.
  const hazeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uEnergy: { value: 0 },
      uOverdrive: { value: 0 },
      uColorA: { value: new THREE.Color(MINT) },
      uColorB: { value: new THREE.Color(LILAC) },
    },
    vertexShader: WALL_VERTEX,
    fragmentShader: HAZE_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(40, 16), hazeMaterial);
  haze.position.set(0, 6.2, -9.6);
  scene.add(haze);

  // Прожекторы: конусы света, качаются и светлеют от баса.
  const coneGeometry = new THREE.ConeGeometry(1.7, BEAM_LENGTH, 24, 1, true);
  coneGeometry.translate(0, -BEAM_LENGTH / 2, 0);
  const glow = glowTexture();
  const cones = [];
  const lampPositions = [];
  const lampColors = [];
  const coneColors = [MINT, LILAC, PINK, LILAC, MINT, PINK];
  for (let index = 0; index < coneColors.length; index++) {
    const tint = new THREE.Color(coneColors[index]);
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: tint }, uOpacity: { value: 0.2 } },
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const cone = new THREE.Mesh(coneGeometry, material);
    cone.position.set(-11 + index * 4.4, 13.5, -7);
    cone.userData.phase = index * 1.7;
    cone.userData.base = tint.clone();
    scene.add(cone);
    cones.push(cone);
    lampPositions.push(cone.position.x, cone.position.y, cone.position.z);
    lampColors.push(tint.r, tint.g, tint.b);
  }
  const lampGeometry = new THREE.BufferGeometry();
  lampGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lampPositions, 3));
  lampGeometry.setAttribute('color', new THREE.Float32BufferAttribute(lampColors, 3));
  const lamps = new THREE.Points(lampGeometry, new THREE.PointsMaterial({ map: glow, size: 1.5, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(lamps);

  // Толпа: силуэты инстансами, подпрыгивают от баса.
  const ROWS = eco ? 9 : 11;
  const PER_ROW = eco ? 28 : 34;
  const COUNT = ROWS * PER_ROW;
  const seeds = new Float32Array(COUNT * 4);
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < PER_ROW; column++) {
      const index = row * PER_ROW + column;
      seeds[index * 4] = (column - (PER_ROW - 1) / 2) * 0.66 + (hash(index * 1.37) - 0.5) * 0.3;
      seeds[index * 4 + 1] = 1.0 + row * 0.7 + (hash(index * 2.11) - 0.5) * 0.25;
      seeds[index * 4 + 2] = hash(index * 3.7) * 6.283;
      seeds[index * 4 + 3] = 0.86 + hash(index * 5.3) * 0.3;
    }
  }
  const crowdMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uRimA: { value: new THREE.Color(MINT) },
      uRimB: { value: new THREE.Color(LILAC) },
      uEnergy: { value: 0 },
    },
    vertexShader: CROWD_VERTEX,
    fragmentShader: CROWD_FRAGMENT,
  });
  const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.42, 3, 8), crowdMaterial, COUNT);
  crowd.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(crowd);
  const matrix = new THREE.Matrix4();

  // Светящиеся палочки над толпой.
  const STICKS = Math.round(COUNT / 4);
  const stickPositions = new Float32Array(STICKS * 3);
  const stickColors = new Float32Array(STICKS * 3);
  const mint = new THREE.Color(MINT);
  const lilac = new THREE.Color(LILAC);
  const pink = new THREE.Color(PINK);
  for (let index = 0; index < STICKS; index++) {
    const source = index * 4;
    const color = index % 3 === 0 ? mint : index % 3 === 1 ? lilac : pink;
    stickColors[index * 3] = color.r; stickColors[index * 3 + 1] = color.g; stickColors[index * 3 + 2] = color.b;
    stickPositions[index * 3] = seeds[source * 4] + 0.3;
    stickPositions[index * 3 + 1] = 1.15;
    stickPositions[index * 3 + 2] = seeds[source * 4 + 1];
  }
  const stickGeometry = new THREE.BufferGeometry();
  stickGeometry.setAttribute('position', new THREE.BufferAttribute(stickPositions, 3));
  stickGeometry.setAttribute('color', new THREE.BufferAttribute(stickColors, 3));
  const sticks = new THREE.Points(stickGeometry, new THREE.PointsMaterial({ map: glow, size: 0.32, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(sticks);

  // Звёзды над сценой.
  const starPositions = new Float32Array(150 * 3);
  for (let index = 0; index < 150; index++) {
    starPositions[index * 3] = (hash(index * 1.9) - 0.5) * 110;
    starPositions[index * 3 + 1] = 15 + hash(index * 2.7) * 32;
    starPositions[index * 3 + 2] = -42 - hash(index * 3.3) * 30;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ map: glow, color: 0xdfe8ff, size: 0.34, transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
  scene.add(stars);

  const bands = wallMaterial.uniforms.uBands.value;
  const amber = new THREE.Color(AMBER);
  const blend = new THREE.Color();
  let overdriveMix = 0;
  let ambientTime = 0;
  let lastNow = null;
  let disposed = false;
  let firstRenderMs = null;
  let maxRenderMs = 0;

  function render(state) {
    const now = Number(state.now) || 0;
    if (lastNow === null) lastNow = now;
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    // При уменьшенном движении музыкальная сцена замирает: ноты остаются на 2D-холсте,
    // а прожекторы, толпа и LED-стена не создают фоновой анимации.
    if (!state.reduced) ambientTime += dt;
    const time = ambientTime;
    const energy = state.reduced ? 0 : state.energy;
    const bass = state.reduced ? 0 : state.bass;
    const mid = state.reduced ? 0.5 : state.mid;
    overdriveMix = state.reduced ? 0 : overdriveMix + ((state.overdrive ? 1 : 0) - overdriveMix) * 0.14;
    wallMaterial.uniforms.uTime.value = time;
    wallMaterial.uniforms.uEnergy.value = energy;
    wallMaterial.uniforms.uOverdrive.value = overdriveMix;
    hazeMaterial.uniforms.uEnergy.value = energy;
    hazeMaterial.uniforms.uOverdrive.value = overdriveMix;
    crowdMaterial.uniforms.uEnergy.value = energy;
    for (let index = 0; index < BANDS; index++) bands[index] = state.reduced ? 0 : state.bands[index];
    for (const cone of cones) {
      cone.rotation.z = Math.sin(time * 0.6 + cone.userData.phase) * 0.35 + (mid - 0.5) * 0.15;
      blend.copy(cone.userData.base).lerp(amber, overdriveMix * 0.55);
      cone.material.uniforms.uColor.value.copy(blend);
      cone.material.uniforms.uOpacity.value = Math.min(0.75, 0.3 + bass * 0.4 + overdriveMix * 0.2);
    }
    for (let index = 0; index < COUNT; index++) {
      const scale = seeds[index * 4 + 3];
      const hop = bass * (0.2 + (index % 4) * 0.07) * (0.55 + 0.45 * Math.sin(time * 4.5 + seeds[index * 4 + 2]));
      matrix.makeScale(scale, scale, scale);
      matrix.setPosition(seeds[index * 4], 0.4 * scale + hop, seeds[index * 4 + 1]);
      crowd.setMatrixAt(index, matrix);
    }
    crowd.instanceMatrix.needsUpdate = true;
    for (let index = 0; index < STICKS; index++) {
      const source = index * 4;
      const hop = bass * (0.2 + (source % 4) * 0.07) * (0.55 + 0.45 * Math.sin(time * 4.5 + seeds[source * 4 + 2]));
      stickPositions[index * 3 + 1] = 1.15 + hop * 1.3;
    }
    stickGeometry.attributes.position.needsUpdate = true;
    const renderStartedAt = performance.now();
    renderer.render(scene, camera);
    const renderMs = performance.now() - renderStartedAt;
    if (firstRenderMs === null) firstRenderMs = renderMs;
    maxRenderMs = Math.max(maxRenderMs, renderMs);
  }

  function resize(width, height, ratio) {
    renderer.setPixelRatio(Math.min(ratio || 1, eco ? 1 : 1.5));
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  }

  // Компилируем шейдеры до показа WebGL-холста. На поддерживаемых драйверах проверка
  // готовности идёт параллельно, поэтому первый видимый кадр не блокирует интерфейс.
  const compileStartedAt = performance.now();
  let compileMs = null;
  const ready = (typeof renderer.compileAsync === 'function'
    ? renderer.compileAsync(scene, camera)
    : Promise.resolve().then(() => renderer.compile(scene, camera)))
    .then((value) => { compileMs = performance.now() - compileStartedAt; return value; });

  function stats() { return { firstRenderMs, maxRenderMs, compileMs }; }

  function dispose() {
    if (disposed) return;
    disposed = true;
    renderer.dispose();
    glow.dispose();
    scene.traverse((object) => {
      object.geometry?.dispose();
      if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
      else object.material?.dispose();
    });
  }

  return { render, resize, dispose, ready, stats };
}
