/* Hologramme du prof : un visage 3D procédural (three.js, aucun fichier à télécharger).
   La bouche suit le volume de sa voix, il cligne des yeux, et son attitude change selon
   l'état : repos, écoute (il penche la tête, l'anneau réagit à ta voix), parole, réflexion. */
window.Avatar = (() => {
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  let THREE = null;

  async function create(container) {
    try {
      THREE = THREE || await import(THREE_URL);
    } catch (e) {
      return fallback(container);
    }
    const W = () => container.clientWidth || 320, H = () => container.clientHeight || 320;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(W(), H());
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, W() / H(), 0.1, 100);
    camera.position.set(0, 0.15, 6.2);

    const holoColor = new THREE.Color('#38e1b0');
    const accent = new THREE.Color('#7af0ff');

    /* Matériau holographique : contour lumineux (fresnel) + lignes de balayage qui défilent. */
    const holoMat = (color, opacity = 0.9) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uOpacity: { value: opacity }, uGlow: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
        void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vY = wp.y;
          vN = normalize(normalMatrix * normal); vec4 mv = viewMatrix * wp; vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uGlow;
        varying vec3 vN; varying vec3 vV; varying float vY;
        void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2);
          float scan = 0.55 + 0.45 * sin(vY * 70.0 - uTime * 4.0);
          float flick = 0.92 + 0.08 * sin(uTime * 23.0);
          float a = (0.10 + f * 0.95) * scan * flick * uOpacity + uGlow * 0.25;
          gl_FragColor = vec4(uColor * (0.6 + f + uGlow), a); }`,
    });
    const mats = [];
    const mk = (c, o) => { const m = holoMat(c, o); mats.push(m); return m; };

    const rig = new THREE.Group();
    scene.add(rig);
    const head = new THREE.Group();
    rig.add(head);

    // crâne + visage
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), mk(holoColor, 0.85));
    skull.scale.set(0.92, 1.12, 0.98);
    head.add(skull);
    const wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.005, 3)),
      new THREE.LineBasicMaterial({ color: holoColor, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending })
    );
    wire.scale.copy(skull.scale);
    head.add(wire);

    // yeux
    const eyeMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending });
    const eyes = [-0.33, 0.33].map(x => {
      const g = new THREE.Group();
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 24), eyeMat);
      e.scale.set(1.25, 0.8, 0.5);
      g.add(e);
      g.position.set(x, 0.22, 0.86);
      head.add(g);
      return g;
    });
    // sourcils
    const browMat = new THREE.MeshBasicMaterial({ color: holoColor, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending });
    const brows = [-0.33, 0.33].map((x, i) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.035, 0.03), browMat);
      b.position.set(x, 0.42, 0.88);
      b.rotation.z = i ? -0.08 : 0.08;
      head.add(b);
      return b;
    });
    // nez (discret)
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.25, 16), mk(holoColor, 0.6));
    nose.position.set(0, 0.0, 0.98);
    nose.rotation.x = Math.PI / 2.3;
    head.add(nose);
    // bouche : lèvres (anneau) + intérieur sombre qui s'ouvre
    const mouth = new THREE.Group();
    mouth.position.set(0, -0.38, 0.9);
    head.add(mouth);
    const lips = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 12, 48), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
    mouth.add(lips);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.19, 40), new THREE.MeshBasicMaterial({ color: 0x0b1f1a, transparent: true, opacity: 0.55 }));
    inner.position.z = -0.01;
    mouth.add(inner);

    // cou + épaules
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.6, 32, 1, true), mk(holoColor, 0.5));
    neck.position.y = -1.35;
    rig.add(neck);
    const shoulders = new THREE.Mesh(new THREE.SphereGeometry(1.5, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2.4), mk(holoColor, 0.45));
    shoulders.scale.set(1.25, 0.55, 0.7);
    shoulders.position.y = -2.25;
    rig.add(shoulders);

    // projecteur : disque, anneaux, cône de lumière, particules
    const base = new THREE.Group();
    base.position.y = -2.75;
    scene.add(base);
    const ringMat = new THREE.MeshBasicMaterial({ color: holoColor, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const rings = [1.3, 1.65, 2.0].map((r, i) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.02, r, 96, 1, 0, Math.PI * (1.2 + i * 0.3)), ringMat.clone());
      ring.rotation.x = -Math.PI / 2;
      base.add(ring);
      return ring;
    });
    const coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: holoColor.clone() }, uGlow: { value: 0 } },
      vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uGlow; varying float vY; void main(){ gl_FragColor = vec4(uColor, (1.0 - vY) * (0.10 + uGlow * 0.12)); }',
    });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 1.2, 5.2, 48, 1, true), coneMat);
    cone.position.y = 2.6;
    base.add(cone);
    const pGeo = new THREE.BufferGeometry();
    const N = 260, pos = new Float32Array(N * 3), spd = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 2;
      pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.random() * 5; pos[i * 3 + 2] = Math.sin(a) * r;
      spd[i] = 0.2 + Math.random() * 0.6;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: accent, size: 0.035, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending }));
    base.add(particles);

    // état piloté de l'extérieur
    const st = { mode: 'idle', speak: 0, listen: 0, mouth: 0, blink: 0, nextBlink: 2, look: { x: 0, y: 0 } };
    const clock = new THREE.Clock();
    let raf = 0, alive = true;

    function frame() {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
      // bouche : suit le volume de la voix (lissé), avec un peu de variation pour ne pas faire « robot »
      const target = st.mode === 'speaking' ? Math.min(1, st.speak * 3.2) * (0.75 + 0.25 * Math.sin(t * 31)) : 0;
      st.mouth += (target - st.mouth) * Math.min(1, dt * 18);
      inner.scale.set(1 - st.mouth * 0.15, 0.12 + st.mouth * 1.25, 1);
      lips.scale.set(1 - st.mouth * 0.12, 0.45 + st.mouth * 0.95, 1);
      // clignement
      st.nextBlink -= dt;
      if (st.nextBlink <= 0) { st.blink = 1; st.nextBlink = 2 + Math.random() * 3.5; }
      st.blink = Math.max(0, st.blink - dt * 7);
      const lid = 1 - Math.sin(st.blink * Math.PI);
      eyes.forEach(e => { e.scale.y = Math.max(0.08, lid); });
      // attitude
      const listening = st.mode === 'listening', thinking = st.mode === 'thinking', speaking = st.mode === 'speaking';
      const tiltZ = listening ? 0.12 : thinking ? -0.06 : 0;
      head.rotation.z += (tiltZ + Math.sin(t * 0.7) * 0.02 - head.rotation.z) * dt * 3;
      head.rotation.y += ((thinking ? 0.25 * Math.sin(t * 0.9) : st.look.x * 0.35) + Math.sin(t * 0.5) * 0.05 - head.rotation.y) * dt * 3;
      head.rotation.x += ((speaking ? Math.sin(t * 2.3) * 0.04 : 0) + st.look.y * 0.2 - head.rotation.x) * dt * 3;
      rig.position.y = Math.sin(t * 1.2) * 0.05;
      const browLift = (speaking ? st.mouth * 0.06 : 0) + (listening ? 0.05 + st.listen * 0.08 : 0) + (thinking ? 0.03 : 0);
      brows.forEach((b, i) => { b.position.y = 0.42 + browLift; b.rotation.z = (i ? -1 : 1) * (thinking ? 0.18 : 0.08); });
      // lueur générale
      const glow = speaking ? st.mouth * 0.8 : listening ? st.listen * 1.2 : thinking ? 0.25 + 0.15 * Math.sin(t * 5) : 0;
      mats.forEach(m => { m.uniforms.uTime.value = t; m.uniforms.uGlow.value += (glow - m.uniforms.uGlow.value) * dt * 6; });
      coneMat.uniforms.uGlow.value = mats[0].uniforms.uGlow.value;
      rings.forEach((r, i) => {
        r.rotation.z += dt * (0.25 + i * 0.12) * (i % 2 ? -1 : 1) * (thinking ? 4 : 1);
        r.material.opacity = 0.35 + (listening ? st.listen * 0.6 : 0) + (i === 0 && speaking ? st.mouth * 0.4 : 0);
        const sc = 1 + (listening ? st.listen * 0.12 * (i + 1) : 0);
        r.scale.set(sc, sc, sc);
      });
      const p = pGeo.attributes.position.array;
      for (let i = 0; i < N; i++) { p[i * 3 + 1] += spd[i] * dt * (speaking ? 1.6 : 1); if (p[i * 3 + 1] > 5) p[i * 3 + 1] = 0; }
      pGeo.attributes.position.needsUpdate = true;
      renderer.render(scene, camera);
    }
    frame();

    const onResize = () => { renderer.setSize(W(), H()); camera.aspect = W() / H(); camera.updateProjectionMatrix(); };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);
    const onMove = e => {
      const r = container.getBoundingClientRect();
      st.look.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      st.look.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    };
    window.addEventListener('pointermove', onMove);

    return {
      setMode(m) { st.mode = m; },
      setSpeakLevel(v) { st.speak = v; },
      setListenLevel(v) { st.listen = st.listen * 0.6 + v * 0.4; },
      destroy() {
        alive = false;
        cancelAnimationFrame(raf);
        ro.disconnect();
        window.removeEventListener('pointermove', onMove);
        renderer.dispose();
        container.innerHTML = '';
      },
    };
  }

  /* Sans WebGL ou hors ligne : un visage simple en CSS qui réagit de la même façon. */
  function fallback(container) {
    container.innerHTML = '<div class="holo-2d"><div class="h2-eyes"><i></i><i></i></div><div class="h2-mouth"></div></div>';
    const mouth = container.querySelector('.h2-mouth'), face = container.querySelector('.holo-2d');
    let mode = 'idle', level = 0;
    const id = setInterval(() => {
      const open = mode === 'speaking' ? Math.min(1, level * 3) : 0;
      mouth.style.transform = `scaleY(${0.2 + open})`;
      face.dataset.mode = mode;
    }, 60);
    return {
      setMode(m) { mode = m; },
      setSpeakLevel(v) { level = v; },
      setListenLevel() {},
      destroy() { clearInterval(id); container.innerHTML = ''; },
    };
  }

  return { create };
})();
