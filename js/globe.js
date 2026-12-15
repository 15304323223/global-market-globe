/* ============================================================
   三维地球视图：深海军蓝球体、Natural Earth 陆地点阵、
   纤细传导弧线、移动光点、市场节点、标签避让与镜头运动
   ============================================================ */
(function () {
  'use strict';
  const T = window.THREE;
  const M = window.MODEL;

  const UP = new T.Color('#d98a86');
  const DOWN = new T.Color('#7fb79c');
  const NEUTRAL = new T.Color('#a7c4d4');

  function v3(lat, lon, r) {
    const la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    return new T.Vector3(Math.cos(la) * Math.sin(lo) * r, Math.sin(la) * r, Math.cos(la) * Math.cos(lo) * r);
  }
  function mixColor(a, b, t) { return a.clone().lerp(b, t); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function makeRadialTexture(stops) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(function (s) { grd.addColorStop(s[0], s[1]); });
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const tex = new T.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }
  function makeRingTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 4;
    g.shadowColor = 'rgba(255,255,255,0.8)'; g.shadowBlur = 8;
    g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2); g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke();
    return new T.CanvasTexture(c);
  }

  function arcCurve(a, b) {
    const va = v3(a.lat, a.lon, 1).normalize();
    const vb = v3(b.lat, b.lon, 1).normalize();
    const angle = va.angleTo(vb);
    const sinA = Math.sin(angle);
    const h = 0.075 + 0.30 * (angle / Math.PI);
    const pts = [];
    const seg = 40;
    for (let i = 0; i <= seg; i++) {
      const s = i / seg;
      let p;
      if (sinA < 1e-5) p = va.clone();
      else p = va.clone().multiplyScalar(Math.sin((1 - s) * angle) / sinA)
        .add(vb.clone().multiplyScalar(Math.sin(s * angle) / sinA));
      const r = 1.012 + h * Math.sin(Math.PI * s);
      pts.push(p.normalize().multiplyScalar(r));
    }
    return new T.CatmullRomCurve3(pts);
  }

  class GlobeView {
    constructor(stage, labelLayer, callbacks) {
      this.stage = stage;
      this.labelLayer = labelLayer;
      this.cb = callbacks || {};
      this.width = stage.clientWidth || 900;
      this.height = stage.clientHeight || 700;

      this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(this.width, this.height);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.domElement.className = 'globe-canvas';
      stage.insertBefore(this.renderer.domElement, stage.firstChild);

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(40, this.width / this.height, 0.1, 100);
      this.camera.position.set(0, 0, 3.05);
      this.camera.lookAt(0, 0, 0);
      this.targetZoom = 3.05;

      this.globe = new T.Group();
      this.globe.rotation.order = 'YXZ';
      this.globe.rotation.y = 0.42;
      this.globe.rotation.x = 0.17;
      this.scene.add(this.globe);

      this.dotTex = makeRadialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.86)'], [1, 'rgba(255,255,255,0)']]);
      this.glowTex = makeRadialTexture([[0, 'rgba(255,255,255,0.92)'], [0.28, 'rgba(255,255,255,0.38)'], [1, 'rgba(255,255,255,0)']]);
      this.ringTex = makeRingTexture();

      this.hitMeshes = [];
      this._tmpV = new T.Vector3();
      this._buildLights();
      this._buildGlobe();
      this._buildBackgroundHalo();
      this._buildSource();
      this._buildNodes();
      this.linkGroup = new T.Group();
      this.globe.add(this.linkGroup);
      this.linkObjects = [];

      this.hoverId = null;
      this.selectedId = null;
      this.dragging = false;
      this.lastInteraction = performance.now();
      this.focusTween = null;
      this.raycaster = new T.Raycaster();
      this.pointer = new T.Vector2();

      this._bindPointer();
      this._resize = this._resize.bind(this);
      window.addEventListener('resize', this._resize);
      if (window.ResizeObserver) {
        this.ro = new ResizeObserver(this._resize);
        this.ro.observe(stage);
      }
    }

    /* ---------- 场景基础 ---------- */
    _buildLights() {
      this.scene.add(new T.AmbientLight(0x5a89a6, 0.62));
      const key = new T.DirectionalLight(0xa9d6e8, 0.58);
      key.position.set(2.2, 1.4, 3.2);
      this.scene.add(key);
      const fill = new T.DirectionalLight(0x2b5674, 0.32);
      fill.position.set(-2.4, -1.0, -2.0);
      this.scene.add(fill);
    }

    _buildGlobe() {
      const ocean = new T.Mesh(
        new T.SphereGeometry(1, 72, 54),
        new T.MeshPhongMaterial({ color: 0x0e2c45, emissive: 0x071827, specular: 0x000000, shininess: 1 })
      );
      this.globe.add(ocean);

      // 极淡的经纬网，给出空间结构而不喧宾夺主
      const grid = [];
      for (let lon = -180; lon < 180; lon += 30) {
        for (let lat = -80; lat < 80; lat += 4) {
          const a = v3(lat, lon, 1.003), b = v3(lat + 4, lon, 1.003);
          grid.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        for (let lon = -180; lon < 180; lon += 4) {
          const a = v3(lat, lon, 1.003), b = v3(lat, lon + 4, 1.003);
          grid.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      const gg = new T.BufferGeometry();
      gg.setAttribute('position', new T.Float32BufferAttribute(grid, 3));
      this.globe.add(new T.LineSegments(gg, new T.LineBasicMaterial({
        color: 0x6f9db4, transparent: true, opacity: 0.075, depthWrite: false
      })));

      // Natural Earth 陆地点阵
      const dots = window.LAND_DOTS;
      const pos = new Float32Array(dots.length / 2 * 3);
      const col = new Float32Array(dots.length / 2 * 3);
      const base = new T.Color('#8fc5d6');
      for (let i = 0, k = 0; i < dots.length; i += 2, k++) {
        const p = v3(dots[i], dots[i + 1], 1.007);
        pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
        const j = 0.78 + M.hash(dots[i] + ':' + dots[i + 1]) * 0.32;
        col[k * 3] = base.r * j; col[k * 3 + 1] = base.g * j; col[k * 3 + 2] = base.b * j;
      }
      const dg = new T.BufferGeometry();
      dg.setAttribute('position', new T.BufferAttribute(pos, 3));
      dg.setAttribute('color', new T.BufferAttribute(col, 3));
      this.globe.add(new T.Points(dg, new T.PointsMaterial({
        size: 0.0145, sizeAttenuation: true, map: this.dotTex, vertexColors: true,
        transparent: true, opacity: 1.0, depthWrite: false, alphaTest: 0.02
      })));

      // 海岸线：细发丝轮廓
      const coast = [];
      (window.COAST_RINGS || []).forEach(function (ring) {
        for (let i = 0; i + 3 < ring.length; i += 2) {
          const a = v3(ring[i + 1], ring[i], 1.009);
          const b = v3(ring[i + 3], ring[i + 2], 1.009);
          coast.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      });
      const cg = new T.BufferGeometry();
      cg.setAttribute('position', new T.Float32BufferAttribute(coast, 3));
      this.globe.add(new T.LineSegments(cg, new T.LineBasicMaterial({
        color: 0x8fc3d2, transparent: true, opacity: 0.17, depthWrite: false
      })));

      // 柔和边缘光（fresnel，低强度）
      const atm = new T.Mesh(
        new T.SphereGeometry(1.055, 64, 48),
        new T.ShaderMaterial({
          uniforms: { glowColor: { value: new T.Color('#5aa4c0') }, strength: { value: 0.48 } },
          vertexShader: 'varying vec3 vNormal; void main(){ vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: 'uniform vec3 glowColor; uniform float strength; varying vec3 vNormal; void main(){ float i = pow(max(0.0, 0.62 - dot(vNormal, vec3(0.0,0.0,1.0))), 3.2); gl_FragColor = vec4(glowColor, 1.0) * i * strength; }',
          side: T.BackSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false
        })
      );
      this.scene.add(atm);
    }

    _buildBackgroundHalo() {
      const s = new T.Sprite(new T.SpriteMaterial({
        map: this.glowTex, color: new T.Color('#2c6f8c'),
        transparent: true, opacity: 0.22, depthWrite: false, depthTest: true
      }));
      s.scale.set(3.5, 3.5, 1);
      s.position.set(0, 0, -0.8);
      s.renderOrder = -1;
      this.scene.add(s);
    }

    _buildSource() {
      this.sourceGroup = new T.Group();
      const core = new T.Sprite(new T.SpriteMaterial({
        map: this.glowTex, color: new T.Color('#e2d3ad'), transparent: true,
        opacity: 0.85, depthWrite: false
      }));
      core.scale.set(0.085, 0.085, 1);
      const ring = new T.Sprite(new T.SpriteMaterial({
        map: this.ringTex, color: new T.Color('#d6c39b'), transparent: true,
        opacity: 0.65, depthWrite: false
      }));
      ring.scale.set(0.13, 0.13, 1);
      const pulse = new T.Sprite(new T.SpriteMaterial({
        map: this.ringTex, color: new T.Color('#e7d9b8'), transparent: true,
        opacity: 0, depthWrite: false
      }));
      pulse.scale.set(0.13, 0.13, 1);
      this.sourceGroup.add(core, ring, pulse);
      this.sourceCore = core; this.sourceRing = ring; this.sourcePulse = pulse;
      this.globe.add(this.sourceGroup);

      const el = document.createElement('div');
      el.className = 'source-label';
      el.innerHTML = '<span class="source-mark"></span><span class="source-text"></span>';
      this.labelLayer.appendChild(el);
      this.sourceLabelEl = el;
    }

    _buildNodes() {
      this.nodes = {};
      M.MARKETS.forEach(function (m) {
        const p = v3(m.lat, m.lon, 1.019);
        const core = new T.Mesh(
          new T.SphereGeometry(0.0115, 12, 10),
          new T.MeshBasicMaterial({ color: NEUTRAL.clone() })
        );
        core.position.copy(p);
        const glow = new T.Sprite(new T.SpriteMaterial({
          map: this.glowTex, color: NEUTRAL.clone(), transparent: true,
          opacity: 0.34, depthWrite: false
        }));
        glow.position.copy(v3(m.lat, m.lon, 1.021));
        glow.scale.set(0.072, 0.072, 1);
        const ring = new T.Sprite(new T.SpriteMaterial({
          map: this.ringTex, color: new T.Color('#cfe3ee'), transparent: true,
          opacity: 0, depthWrite: false
        }));
        ring.position.copy(v3(m.lat, m.lon, 1.024));
        ring.scale.set(0.10, 0.10, 1);
        const hit = new T.Mesh(
          new T.SphereGeometry(0.042, 8, 6),
          new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
        );
        hit.position.copy(v3(m.lat, m.lon, 1.03));
        hit.userData.marketId = m.id;
        this.globe.add(core, glow, ring, hit);
        this.hitMeshes.push(hit);

        const label = document.createElement('div');
        label.className = 'node-label';
        label.dataset.id = m.id;
        label.innerHTML = '<span class="nl-name">' + m.name + '</span><span class="nl-val">—</span>';
        label.addEventListener('mouseenter', function () { if (this.cb.onHover) this.cb.onHover(m.id); }.bind(this));
        label.addEventListener('mouseleave', function () { if (this.cb.onHover) this.cb.onHover(null); }.bind(this));
        label.addEventListener('click', function (e) { e.stopPropagation(); if (this.cb.onSelect) this.cb.onSelect(m.id); }.bind(this));
        this.labelLayer.appendChild(label);

        this.nodes[m.id] = { market: m, core: core, glow: glow, ring: ring, hit: hit, label: label, pos: p.clone() };
      }, this);

      const info = document.createElement('div');
      info.className = 'node-info';
      this.labelLayer.appendChild(info);
      this.infoEl = info;
    }

    /* ---------- 情景连线 ---------- */
    setRun(run) {
      this.run = run;
      // 清理旧几何
      this.linkObjects.forEach(function (o) {
        o.tube.geometry.dispose(); o.tube.material.dispose();
        o.halo.geometry.dispose(); o.halo.material.dispose();
        o.trail.geometry.dispose(); o.trail.material.dispose();
        this.linkGroup.remove(o.tube, o.halo, o.trail);
      }, this);
      this.linkObjects = [];

      const src = run.scenario.source;
      const self = this;
      this.sourceGroup.position.copy(v3(src.lat, src.lon, 1.045));
      this.sourceLabelEl.querySelector('.source-text').textContent = src.short + ' · 事件源';
      this.sourcePos = { lat: src.lat, lon: src.lon };

      run.links.forEach(function (l) {
        const a = l.from === 'src' ? self.sourcePos : M.MARKET_BY_ID[l.from];
        const b = M.MARKET_BY_ID[l.to];
        const curve = arcCurve(a, b);
        const radius = 0.0016 + 0.0030 * l.strength;
        const col = new T.Color(l.color);

        const tube = new T.Mesh(
          new T.TubeGeometry(curve, 72, radius, 4, false),
          new T.MeshBasicMaterial({ color: col.clone(), transparent: true, opacity: 0.2, depthWrite: false })
        );
        const halo = new T.Mesh(
          new T.TubeGeometry(curve, 72, radius * 2.8, 4, false),
          new T.MeshBasicMaterial({ color: col.clone(), transparent: true, opacity: 0, depthWrite: false })
        );
        const N = 12;
        const tg = new T.BufferGeometry();
        tg.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
        tg.setAttribute('color', new T.BufferAttribute(new Float32Array(N * 3), 3));
        const trail = new T.Points(tg, new T.PointsMaterial({
          size: 0.027, sizeAttenuation: true, map: self.dotTex, vertexColors: true,
          transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending
        }));
        trail.visible = false;
        self.linkGroup.add(tube, halo, trail);
        self.linkObjects.push({
          data: l, curve: curve, tube: tube, halo: halo, trail: trail,
          color: col, n: N, radius: radius
        });
      });
    }

    /* ---------- 交互 ---------- */
    _bindPointer() {
      const el = this.renderer.domElement;
      let downX = 0, downY = 0, moved = 0, lastX = 0, lastY = 0;

      el.addEventListener('pointerdown', function (e) {
        this.dragging = true; moved = 0;
        downX = lastX = e.clientX; downY = lastY = e.clientY;
        el.setPointerCapture(e.pointerId);
        this.focusTween = null;
        this.lastInteraction = performance.now();
      }.bind(this));

      el.addEventListener('pointermove', function (e) {
        if (this.dragging) {
          const dx = e.clientX - lastX, dy = e.clientY - lastY;
          lastX = e.clientX; lastY = e.clientY;
          moved += Math.abs(dx) + Math.abs(dy);
          this.globe.rotation.y += dx * 0.0052;
          this.globe.rotation.x = clamp(this.globe.rotation.x + dy * 0.0042, -1.15, 1.15);
          this.lastInteraction = performance.now();
        } else {
          this._pick(e, true);
        }
      }.bind(this));

      el.addEventListener('pointerup', function (e) {
        this.dragging = false;
        this.lastInteraction = performance.now();
        if (moved < 5) this._pick(e, false);
      }.bind(this));
      el.addEventListener('pointercancel', function () { this.dragging = false; }.bind(this));
      el.addEventListener('pointerleave', function () {
        if (!this.dragging && this.cb.onHover) this.cb.onHover(null);
      }.bind(this));

      el.addEventListener('wheel', function (e) {
        e.preventDefault();
        this.targetZoom = clamp(this.targetZoom + e.deltaY * 0.0018, 1.85, 4.8);
        this.lastInteraction = performance.now();
      }.bind(this), { passive: false });
    }

    _pick(e, hoverOnly) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
      // 只接受地球正面的点
      let id = null;
      for (let i = 0; i < hits.length; i++) {
        const wp = hits[i].object.getWorldPosition(this._tmpV.clone());
        if (wp.dot(this.camera.position.clone().normalize()) > 1 / this.camera.position.z + 0.02) {
          id = hits[i].object.userData.marketId; break;
        }
      }
      if (hoverOnly) { if (this.cb.onHover) this.cb.onHover(id); }
      else if (id && this.cb.onSelect) this.cb.onSelect(id);
    }

    focusOn(marketId) {
      const m = M.MARKET_BY_ID[marketId];
      if (!m) return;
      const p = v3(m.lat, m.lon, 1);
      const pitch = Math.atan2(p.y, p.z);
      const yaw = Math.atan2(-p.x, Math.sqrt(p.y * p.y + p.z * p.z));
      let dy = ((yaw - this.globe.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.focusTween = {
        t: 0, dur: 0.85,
        y0: this.globe.rotation.y, x0: this.globe.rotation.x,
        y1: this.globe.rotation.y + dy, x1: pitch * 0.72,
        z0: this.targetZoom, zoom: 2.55
      };
      this.lastInteraction = performance.now();
    }

    resetView() {
      this.focusTween = {
        t: 0, dur: 0.9, y0: this.globe.rotation.y, x0: this.globe.rotation.x,
        y1: 0.42, x1: 0.17, z0: this.targetZoom, zoom: 3.05
      };
    }

    setSelection(id) { this.selectedId = id; this.lastInteraction = performance.now(); }
    setHover(id) { this.hoverId = id; }

    _resize() {
      const w = this.stage.clientWidth, h = this.stage.clientHeight;
      if (!w || !h) return;
      this.width = w; this.height = h;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }

    /* ---------- 每帧更新 ---------- */
    update(t, dt, state) {
      const run = this.run;
      if (!run) return;

      // 镜头：缓动聚焦 + 空闲自转
      if (this.focusTween) {
        const f = this.focusTween;
        f.t += dt / f.dur;
        const k = ease(clamp(f.t, 0, 1));
        this.globe.rotation.y = f.y0 + (f.y1 - f.y0) * k;
        this.globe.rotation.x = f.x0 + (f.x1 - f.x0) * k;
        this.targetZoom = f.z0 + (f.zoom - f.z0) * k;
        if (f.t >= 1) this.focusTween = null;
      } else if (!this.dragging && !this.selectedId && performance.now() - this.lastInteraction > 4200) {
        this.globe.rotation.y += dt * 0.018;
      }
      this.camera.position.z += (this.targetZoom - this.camera.position.z) * Math.min(1, dt * 6);
      this.globe.updateMatrixWorld(true);

      // 事件源脉冲
      const pulseT = t < 0.16 ? t / 0.16 : 0;
      const breathe = 0.6 + 0.16 * Math.sin(t * 22);
      this.sourceRing.material.opacity = 0.32 + 0.30 * breathe;
      this.sourceRing.scale.setScalar(0.125 + 0.012 * Math.sin(t * 12));
      this.sourceCore.material.opacity = 0.62 + 0.22 * breathe;
      this.sourcePulse.material.opacity = pulseT > 0 ? (1 - pulseT) * 0.55 : 0;
      this.sourcePulse.scale.setScalar(0.12 + pulseT * 0.42);

      const selectedPath = this.selectedId ? M.pathTo(run, this.selectedId) : null;
      const pathSet = {};
      if (selectedPath) selectedPath.forEach(function (l) { pathSet[l.to] = true; });
      const dim = !!this.selectedId;

      // 连线与移动光点
      this.linkObjects.forEach(function (o) {
        const l = o.data;
        const travel = M.smoothstep(l.t0, l.t1, t);
        const onPath = pathSet[l.to];
        let opacity;
        if (dim) opacity = onPath ? 0.82 : 0.055;
        else opacity = (0.13 + 0.30 * l.strength) * (0.30 + 0.70 * travel);
        o.tube.material.opacity = opacity;
        o.halo.material.opacity = dim && onPath ? 0.11 : 0;

        const active = t >= l.t0 && t <= l.t1 + 0.045;
        o.trail.visible = active && (!dim || onPath);
        if (o.trail.visible) {
          const u = clamp((t - l.t0) / (l.t1 - l.t0), 0, 1);
          const pos = o.trail.geometry.attributes.position.array;
          const col = o.trail.geometry.attributes.color.array;
          for (let k = 0; k < o.n; k++) {
            const uk = clamp(u - k * 0.013, 0, 1);
            const p = o.curve.getPointAt(uk);
            pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
            const fade = Math.pow(1 - k / o.n, 1.7) * (k === 0 ? 1.55 : 1);
            col[k * 3] = o.color.r * fade; col[k * 3 + 1] = o.color.g * fade; col[k * 3 + 2] = o.color.b * fade;
          }
          o.trail.geometry.attributes.position.needsUpdate = true;
          o.trail.geometry.attributes.color.needsUpdate = true;
          o.trail.material.opacity = (dim ? 1 : 0.85) * (1 - M.smoothstep(l.t1, l.t1 + 0.05, t) * 0.8);
        }
      });

      // 节点颜色、光晕、到达闪光
      const camDir = this.camera.position.clone().normalize();
      const frontLimit = 1 / this.camera.position.z + 0.015;
      const placed = [];
      const entries = [];
      M.MARKETS.forEach(function (m) {
        const node = this.nodes[m.id];
        const val = M.marketAt(run, m.id, t);
        const act = M.activation(run, m.id, t);
        const norm = clamp(val / (run.maxAbs * 1.05 || 1), -1, 1);
        const tint = norm >= 0 ? mixColor(NEUTRAL, UP, Math.abs(norm) * 0.92) : mixColor(NEUTRAL, DOWN, Math.abs(norm) * 0.92);
        node.core.material.color.copy(tint);
        node.glow.material.color.copy(tint);
        const boost = Math.abs(norm) * 0.45;
        node.glow.material.opacity = 0.26 + boost + (this.selectedId === m.id ? 0.22 : 0);
        node.glow.scale.setScalar(0.068 + Math.abs(norm) * 0.035 + (this.selectedId === m.id ? 0.025 : 0));

        const hitL = run.linkByTo[m.id];
        const flash = hitL ? Math.exp(-Math.pow((t - hitL.t1) / 0.055, 2)) : 0;
        node.ring.material.opacity = Math.max(this.selectedId === m.id ? 0.62 : 0, flash * 0.75);
        node.ring.scale.setScalar(0.10 + flash * 0.14 + (this.selectedId === m.id ? 0.022 : 0));
        node.core.scale.setScalar(1 + flash * 0.7 + (this.selectedId === m.id ? 0.25 : 0));

        const world = node.hit.getWorldPosition(this._tmpV.clone());
        const facing = world.dot(camDir);
        const proj = world.clone().project(this.camera);
        const sx = (proj.x * 0.5 + 0.5) * this.width;
        const sy = (-proj.y * 0.5 + 0.5) * this.height;
        const visible = facing > frontLimit;
        entries.push({
          id: m.id, node: node, x: sx, y: sy, visible: visible, val: val, act: act,
          priority: (this.selectedId === m.id ? 100 : 0) + (this.hoverId === m.id ? 60 : 0) + Math.abs(norm) * 10 + (this.selectedId === m.id ? 5 : 0)
        });
      }, this);

      // 标签避让：优先选中/悬停，其余按影响强度排序，重叠则隐藏
      entries.sort(function (a, b) { return b.priority - a.priority; });
      let infoTarget = null;
      const W = this.width, H = this.height;

      // 事件源标签先占位，避免被相邻的市场标签压住
      const sw = this.sourceGroup.getWorldPosition(this._tmpV.clone());
      const sProj = sw.clone().project(this.camera);
      const sVis = sw.dot(camDir) > frontLimit;
      this.sourceLabelEl.style.display = sVis ? 'flex' : 'none';
      if (sVis) {
        const sx = clamp((sProj.x * 0.5 + 0.5) * W + 13, 8, W - 132);
        const sy = clamp((-sProj.y * 0.5 + 0.5) * H - 27, 8, H - 26);
        this.sourceLabelEl.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
        placed.push([sx - 6, sy - 5, sx + 118, sy + 18]);
      }

      // 先为选中的信息框预留区域，避免普通标签挤到信息框上
      const primary = entries.filter(function (e) {
        return e.visible && (this.selectedId === e.id || this.hoverId === e.id);
      }, this)[0];
      if (primary) {
        const w = 88, h = 22;
        let x = primary.x + 12, y = primary.y - 11;
        if (x + w > W - 8) x = primary.x - w - 12;
        x = clamp(x, 6, W - w - 6); y = clamp(y, 6, H - h - 6);
        const iw = 214, ih = 208;
        let ix = x, iy = y + h + 8;
        if (ix + iw > W - 10) ix = x - iw + w;
        if (iy + ih > H - 10) iy = Math.max(8, y - ih - 8);
        ix = clamp(ix, 8, W - iw - 8); iy = clamp(iy, 8, H - ih - 8);
        placed.push([ix - 6, iy - 6, ix + iw + 6, iy + ih + 6]);
      }

      entries.forEach(function (e) {
        const label = e.node.label;
        if (!e.visible) { label.style.display = 'none'; return; }
        const valEl = label.querySelector('.nl-val');
        valEl.textContent = M.fmtPct(e.val);
        valEl.className = 'nl-val ' + M.pctClass(e.val);
        label.classList.toggle('is-selected', this.selectedId === e.id);
        label.classList.toggle('is-hovered', this.hoverId === e.id);
        label.classList.toggle('is-settled', e.act > 0.98);

        const w = 88, h = 22;
        const forced = this.selectedId === e.id || this.hoverId === e.id;
        const cand = [
          [e.x + 12, e.y - 11], [e.x - w - 12, e.y - 11],
          [e.x - w / 2, e.y - 34], [e.x - w / 2, e.y + 12],
          [e.x + 12, e.y + 12], [e.x - w - 12, e.y - 34]
        ];
        let chosen = null, rect = null;
        for (let ci = 0; ci < cand.length; ci++) {
          const x = clamp(cand[ci][0], 6, W - w - 6);
          const y = clamp(cand[ci][1], 6, H - h - 6);
          const r = [x - 4, y - 4, x + w + 4, y + h + 4];
          let ok = true;
          for (let i = 0; i < placed.length; i++) {
            const p = placed[i];
            if (r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]) { ok = false; break; }
          }
          if (ok) { chosen = [x, y]; rect = r; break; }
        }
        if (!chosen) {
          if (!forced) { label.style.display = 'none'; return; }
          chosen = [clamp(cand[0][0], 6, W - w - 6), clamp(cand[0][1], 6, H - h - 6)];
          rect = [chosen[0] - 4, chosen[1] - 4, chosen[0] + w + 4, chosen[1] + h + 4];
        }
        label.style.display = 'flex';
        label.style.transform = 'translate(' + chosen[0].toFixed(1) + 'px,' + chosen[1].toFixed(1) + 'px)';
        placed.push(rect);
        if (!infoTarget && forced) {
          infoTarget = { e: e, x: chosen[0], y: chosen[1], w: w, h: h };
        }
      }, this);

      // 单个信息框：悬停或选中时展开，细边框 + 深蓝半透明
      if (infoTarget) {
        const e = infoTarget.e, m = M.MARKET_BY_ID[e.id];
        const contrib = run.marketContrib[e.id];
        const k = e.act;
        const rows = M.FACTORS.map(function (f) {
          const v = contrib[f] * k;
          return '<div class="ni-row"><span class="ni-dot" style="background:' + M.CHANNELS[f].color + '"></span>' +
            '<span class="ni-name">' + M.CHANNELS[f].short + '</span>' +
            '<span class="ni-num ' + M.pctClass(v) + '">' + M.fmtPct(v) + '</span></div>';
        }).join('');
        this.infoEl.innerHTML =
          '<div class="ni-head"><span>' + m.name + ' · ' + m.en + '</span><span class="ni-badge">模拟</span></div>' +
          '<div class="ni-index">' + m.index + '</div>' +
          '<div class="ni-main ' + M.pctClass(e.val) + '">' + M.fmtPct(e.val) + '</div>' +
          '<div class="ni-cap">因子贡献拆分（百分点）</div>' + rows +
          '<div class="ni-hint">点击右侧面板可下钻板块与个股</div>';
        const iw = 214, ih = 208;
        let ix = infoTarget.x, iy = infoTarget.y + infoTarget.h + 8;
        if (ix + iw > W - 10) ix = infoTarget.x - iw + infoTarget.w;
        if (iy + ih > H - 10) iy = Math.max(8, infoTarget.y - ih - 8);
        ix = clamp(ix, 8, W - iw - 8); iy = clamp(iy, 8, H - ih - 8);
        this.infoEl.style.display = 'block';
        this.infoEl.style.transform = 'translate(' + ix.toFixed(1) + 'px,' + iy.toFixed(1) + 'px)';
      } else {
        this.infoEl.style.display = 'none';
      }

      this.renderer.render(this.scene, this.camera);
    }
  }

  window.GlobeView = GlobeView;
})();
