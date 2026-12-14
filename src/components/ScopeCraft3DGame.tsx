import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Shield,
  Zap,
  Server,
  Cpu,
  Layers,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Award,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
} from 'lucide-react';
import type { Dictionary } from '../i18n';

interface ScopeCraft3DGameProps {
  dict: Dictionary;
  onBackToOverview?: () => void;
}

type BuildingType = 'frontend' | 'backend' | 'database' | 'ai_core' | 'security' | 'qa_drone';

interface PlacedBuilding {
  id: string;
  type: BuildingType;
  x: number;
  z: number;
  group: THREE.Group;
  level: number;
  health: number;
}

export const ScopeCraft3DGame: React.FC<ScopeCraft3DGameProps> = ({ dict, onBackToOverview }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(false);
  const [selectedTool, setSelectedTool] = useState<BuildingType>('frontend');
  const [budget, setBudget] = useState<number>(50000);
  const [stabilityScore, setStabilityScore] = useState<number>(85);
  const [scopeDriftLevel, setScopeDriftLevel] = useState<number>(12);
  const [score, setScore] = useState<number>(0);
  const [gameStarted, setGameStarted] = useState<boolean>(false);
  const [gameOver, setGameOver] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('Welcome to ScopeCraft 3D! Place modules on the grid to build a robust project architecture.');

  // Audio synthesizer using Web Audio API
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playSound = (type: 'place' | 'success' | 'alert' | 'error') => {
    if (!soundEnabled) return;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (type === 'place') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
      } else if (type === 'success') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
        osc.frequency.setValueAtTime(783.99, now + 0.16); // G5
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.3);
      } else if (type === 'alert') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.setValueAtTime(180, now + 0.15);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.3);
      }
    } catch {
      // Audio context error fallback
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Software WebGL detection
    const isSoftwareGl = (() => {
      try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    // Scene setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x061126);
    scene.fog = new THREE.FogExp2(0x061126, 0.018);

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      1000
    );
    camera.position.set(22, 18, 22);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Studio Environment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Lighting Rig
    const ambientLight = new THREE.HemisphereLight(0xffffff, 0x1e3a5f, 0.7);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xfff5e6, 1.4);
    dirLight.position.set(15, 25, 10);
    dirLight.castShadow = !isSoftwareGl;
    if (dirLight.castShadow) {
      dirLight.shadow.mapSize.width = 2048;
      dirLight.shadow.mapSize.height = 2048;
      dirLight.shadow.camera.near = 0.5;
      dirLight.shadow.camera.far = 60;
      const d = 20;
      dirLight.shadow.camera.left = -d;
      dirLight.shadow.camera.right = d;
      dirLight.shadow.camera.top = d;
      dirLight.shadow.camera.bottom = -d;
      dirLight.shadow.bias = -0.0005;
    }
    scene.add(dirLight);

    // Ground Terrain (Sci-Fi Grid Arena)
    const gridSize = 16;
    const tileSize = 2;
    const terrainGroup = new THREE.Group();

    // Base ground plate
    const baseGeo = new THREE.BoxGeometry(gridSize * tileSize, 0.6, gridSize * tileSize);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x0b2239,
      roughness: 0.8,
      metalness: 0.2,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.3;
    baseMesh.receiveShadow = true;
    terrainGroup.add(baseMesh);

    // Grid lines / tiles
    const tileGeo = new THREE.PlaneGeometry(tileSize - 0.08, tileSize - 0.08);
    const tileMat = new THREE.MeshStandardMaterial({
      color: 0x113355,
      roughness: 0.5,
      metalness: 0.4,
    });

    const halfGrid = (gridSize * tileSize) / 2;
    for (let x = 0; x < gridSize; x++) {
      for (let z = 0; z < gridSize; z++) {
        const tile = new THREE.Mesh(tileGeo, tileMat);
        tile.rotation.x = -Math.PI / 2;
        tile.position.set(
          x * tileSize - halfGrid + tileSize / 2,
          0.01,
          z * tileSize - halfGrid + tileSize / 2
        );
        tile.receiveShadow = true;
        tile.userData = { gridX: x, gridZ: z, isTile: true };
        terrainGroup.add(tile);
      }
    }
    scene.add(terrainGroup);

    // Interactive Raycaster for Building Placement
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const placedBuildings: PlacedBuilding[] = [];

    // Helper: Build 3-12 part procedural models for each building type
    const createBuildingModel = (type: BuildingType): THREE.Group => {
      const group = new THREE.Group();

      if (type === 'frontend') {
        // Frontend Tower (Sleek Glass & Steel Skyscraper)
        // Part 1: Foundation pad
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 1.0, 0.2, 16),
          new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.3, metalness: 0.8 })
        );
        pad.position.y = 0.1;
        pad.castShadow = true;
        group.add(pad);

        // Part 2: Main glass tower body
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(1.2, 3.5, 1.2),
          new THREE.MeshPhysicalMaterial({
            color: 0x60a5fa,
            transmission: 0.6,
            opacity: 0.9,
            transparent: true,
            roughness: 0.1,
            metalness: 0.9,
          })
        );
        tower.position.y = 1.95;
        tower.castShadow = true;
        group.add(tower);

        // Part 3: Accent antenna / spire
        const spire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.08, 1.2, 8),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.9, roughness: 0.1 })
        );
        spire.position.y = 4.3;
        spire.castShadow = true;
        group.add(spire);
      } else if (type === 'backend') {
        // Backend Engine Core (Robust Industrial Server Block)
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(1.6, 0.4, 1.6),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.7 })
        );
        base.position.y = 0.2;
        base.castShadow = true;
        group.add(base);

        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.7, 0.7, 2.2, 12),
          new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.2, metalness: 0.8, emissive: 0x059669, emissiveIntensity: 0.4 })
        );
        core.position.y = 1.5;
        core.castShadow = true;
        group.add(core);

        // Accent cooling rings
        for (let i = 0; i < 3; i++) {
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.8, 0.05, 8, 24),
            new THREE.MeshStandardMaterial({ color: 0x34d399, metalness: 0.9, roughness: 0.1 })
          );
          ring.rotation.x = Math.PI / 2;
          ring.position.y = 0.8 + i * 0.6;
          group.add(ring);
        }
      } else if (type === 'database') {
        // Database Citadel (Multi-tier data vault)
        for (let i = 0; i < 4; i++) {
          const tier = new THREE.Mesh(
            new THREE.CylinderGeometry(1.1 - i * 0.15, 1.2 - i * 0.15, 0.5, 16),
            new THREE.MeshStandardMaterial({
              color: i % 2 === 0 ? 0x8b5cf6 : 0x7c3aed,
              roughness: 0.4,
              metalness: 0.6,
            })
          );
          tier.position.y = 0.25 + i * 0.55;
          tier.castShadow = true;
          group.add(tier);
        }
        // Top crystal beacon
        const beacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.4),
          new THREE.MeshStandardMaterial({ color: 0xc4b5fd, emissive: 0x8b5cf6, emissiveIntensity: 0.8 })
        );
        beacon.position.y = 2.6;
        group.add(beacon);
      } else if (type === 'ai_core') {
        // AI Neural Core (Floating sphere inside energy rings)
        const stand = new THREE.Mesh(
          new THREE.CylinderGeometry(0.8, 1.0, 0.4, 16),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 })
        );
        stand.position.y = 0.2;
        group.add(stand);

        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.6, 24, 24),
          new THREE.MeshPhysicalMaterial({
            color: 0xec4899,
            emissive: 0xdb2777,
            emissiveIntensity: 0.6,
            roughness: 0.1,
            metalness: 0.8,
            transmission: 0.5,
          })
        );
        orb.position.y = 1.6;
        group.add(orb);

        // Gyroscopic rings
        const ring1 = new THREE.Mesh(
          new THREE.TorusGeometry(0.9, 0.04, 12, 32),
          new THREE.MeshStandardMaterial({ color: 0xf472b6, metalness: 0.9, roughness: 0.1 })
        );
        ring1.rotation.x = Math.PI / 3;
        ring1.position.y = 1.6;
        group.add(ring1);
      } else if (type === 'security') {
        // Security Shield Dome (Forcefield shield generator)
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 0.5, 1.5),
          new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.7, roughness: 0.4 })
        );
        base.position.y = 0.25;
        group.add(base);

        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(1.0, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshPhysicalMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.5,
            roughness: 0.1,
            metalness: 0.5,
            transmission: 0.9,
          })
        );
        dome.position.y = 0.5;
        group.add(dome);
      } else {
        // QA Drone Platform (Testing tower with rotating radar)
        const pad = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 0.3, 1.4),
          new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.6, roughness: 0.5 })
        );
        pad.position.y = 0.15;
        group.add(pad);

        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.15, 2.0, 8),
          new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.8, roughness: 0.2 })
        );
        post.position.y = 1.3;
        group.add(post);

        const dish = new THREE.Mesh(
          new THREE.ConeGeometry(0.6, 0.4, 12),
          new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.1 })
        );
        dish.rotation.x = Math.PI;
        dish.position.y = 2.4;
        group.add(dish);
      }

      group.userData = { type };
      return group;
    };

    // Camera Orbit Controls simulation (simple mouse drag rotation & zoom)
    let isDragging = false;
    let previousMousePosition = { x: 0, y: 0 };
    let cameraAngle = Math.PI / 4;
    let cameraHeight = 18;
    let cameraDistance = 28;

    const updateCameraPosition = () => {
      camera.position.x = Math.sin(cameraAngle) * cameraDistance;
      camera.position.z = Math.cos(cameraAngle) * cameraDistance;
      camera.position.y = cameraHeight;
      camera.lookAt(0, 0, 0);
    };
    updateCameraPosition();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2 || e.shiftKey) {
        isDragging = true;
        previousMousePosition = { x: e.clientX, y: e.clientY };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        const deltaX = e.clientX - previousMousePosition.x;
        const deltaY = e.clientY - previousMousePosition.y;
        cameraAngle -= deltaX * 0.008;
        cameraHeight = Math.max(8, Math.min(35, cameraHeight + deltaY * 0.05));
        previousMousePosition = { x: e.clientX, y: e.clientY };
        updateCameraPosition();
      }
    };

    const onMouseUp = () => {
      isDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraDistance = Math.max(12, Math.min(45, cameraDistance + e.deltaY * 0.03));
      updateCameraPosition();
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    domEl.addEventListener('wheel', onWheel, { passive: false });
    domEl.addEventListener('contextmenu', (e) => e.preventDefault());

    // Click to place building on grid
    const onClick = (e: MouseEvent) => {
      const rect = domEl.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / domEl.clientWidth) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / domEl.clientHeight) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(terrainGroup.children, true);

      if (intersects.length > 0) {
        const hit = intersects[0];
        const tileData = hit.object.userData;
        if (tileData && tileData.isTile) {
          const gx = tileData.gridX;
          const gz = tileData.gridZ;

          // Check if spot is occupied
          const existing = placedBuildings.find((b) => b.x === gx && b.z === gz);
          if (!existing) {
            // Place new building
            const cost = 8000;
            if (budget >= cost) {
              setBudget((b) => b - cost);
              setScore((s) => s + 250);
              setStabilityScore((s) => Math.min(100, s + 5));
              setScopeDriftLevel((d) => Math.max(0, d - 3));

              const model = createBuildingModel(selectedTool);
              model.position.set(
                gx * tileSize - halfGrid + tileSize / 2,
                0,
                gz * tileSize - halfGrid + tileSize / 2
              );
              scene.add(model);
              placedBuildings.push({
                id: `${gx}-${gz}`,
                type: selectedTool,
                x: gx,
                z: gz,
                group: model,
                level: 1,
                health: 100,
              });

              playSound('place');
              setMessage(`Successfully deployed ${selectedTool.replace('_', ' ').toUpperCase()} module at grid [${gx}, ${gz}]!`);
            } else {
              playSound('error');
              setMessage('Insufficient budget! Complete more project briefs or wait for funding.');
            }
          } else {
            setMessage(`Grid [${gx}, ${gz}] already has a ${existing.type} module!`);
          }
        }
      }
    };
    domEl.addEventListener('click', onClick);

    // Animation Loop
    let animationFrameId: number;
    const clock = new THREE.Clock();

    const tick = () => {
      const delta = clock.getDelta();

      // Animate placed buildings (subtle hover / rotation)
      placedBuildings.forEach((b, idx) => {
        if (b.group) {
          b.group.position.y = Math.sin(clock.getElapsedTime() * 2 + idx) * 0.05;
        }
      });

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        // Software webgl paced loop
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            animationFrameId = window.setTimeout(tick, 80);
          }
        };
        animationFrameId = window.setTimeout(poll, 5);
      } else {
        animationFrameId = requestAnimationFrame(tick);
      }
    };
    tick();

    // Resize handler
    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
      domEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      domEl.removeEventListener('wheel', onWheel);
      domEl.removeEventListener('click', onClick);
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [selectedTool, soundEnabled, budget]);

  return (
    <div className="relative w-full h-[calc(100vh-80px)] bg-[#061126] text-white overflow-hidden flex flex-col">
      {/* Top Header Bar */}
      <div className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between bg-slate-900/80 backdrop-blur-md border border-slate-700/60 rounded-2xl px-6 py-3 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/30">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              ScopeCraft 3D <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30">Realistic 3D Simulator</span>
            </h1>
            <p className="text-xs text-slate-400">Architect project requirements in a fully interactive 3D PBR environment.</p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-semibold">
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center gap-2 text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            Budget: ₹{budget.toLocaleString()}
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center gap-2 text-blue-400">
            <Shield className="w-4 h-4" />
            Stability: {stabilityScore}%
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center gap-2 text-amber-400">
            <AlertTriangle className="w-4 h-4" />
            Scope Drift: {scopeDriftLevel}%
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center gap-2 text-purple-400">
            <Award className="w-4 h-4" />
            Score: {score}
          </div>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            title={soundEnabled ? 'Mute Sound' : 'Enable Sound'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {onBackToOverview && (
            <button
              onClick={onBackToOverview}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors shadow-lg shadow-blue-600/30"
            >
              Back to BriefReady
            </button>
          )}
        </div>
      </div>

      {/* Main 3D Canvas Container */}
      <div ref={containerRef} className="flex-1 w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Status Notice Banner */}
      <div className="absolute top-20 left-1/2 transform -translate-x-1/2 z-20 pointer-events-none max-w-xl text-center">
        <div className="px-4 py-2 rounded-full bg-slate-900/90 backdrop-blur-md border border-slate-700/80 text-xs text-slate-200 shadow-xl flex items-center gap-2 justify-center">
          <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span>{message} (Hold Right Click + Drag to rotate camera, Scroll to zoom, Click grid tile to deploy module)</span>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div className={`absolute bottom-4 left-1/2 transform -translate-x-1/2 z-30 transition-all duration-300 w-full max-w-4xl px-4`}>
        <div className="bg-slate-900/90 backdrop-blur-xl border border-slate-700/80 rounded-2xl p-4 shadow-2xl flex flex-col gap-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
              <Layers className="w-4 h-4 text-blue-400" />
              <span>Project Module Palettes (Click to Select & Deploy)</span>
            </div>
            <button
              onClick={() => setHudCollapsed(!hudCollapsed)}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
            >
              {hudCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span>{hudCollapsed ? 'Show Dock' : 'Hide Dock'}</span>
            </button>
          </div>

          {!hudCollapsed && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
              {[
                { type: 'frontend' as BuildingType, label: 'Frontend', icon: Sparkles, cost: '₹8,000', desc: 'UI & React View' },
                { type: 'backend' as BuildingType, label: 'Backend', icon: Server, cost: '₹8,000', desc: 'Node & APIs' },
                { type: 'database' as BuildingType, label: 'Database', icon: Cpu, cost: '₹8,000', desc: 'Firestore Vault' },
                { type: 'ai_core' as BuildingType, label: 'AI Engine', icon: Zap, cost: '₹8,000', desc: 'Gemini Analysis' },
                { type: 'security' as BuildingType, label: 'Security', icon: Shield, cost: '₹8,000', desc: 'Scope Shield' },
                { type: 'qa_drone' as BuildingType, label: 'QA Drone', icon: CheckCircle2, cost: '₹8,000', desc: 'Test Suite' },
              ].map((item) => {
                const Icon = item.icon;
                const isSelected = selectedTool === item.type;
                return (
                  <button
                    key={item.type}
                    onClick={() => {
                      setSelectedTool(item.type);
                      playSound('place');
                    }}
                    className={`flex flex-col items-center p-3 rounded-xl border transition-all ${
                      isSelected
                        ? 'bg-blue-600/30 border-blue-500 text-white shadow-lg shadow-blue-500/20 ring-2 ring-blue-500/50'
                        : 'bg-slate-800/60 border-slate-700/80 text-slate-300 hover:bg-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <Icon className={`w-5 h-5 mb-1.5 ${isSelected ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="text-xs font-bold">{item.label}</span>
                    <span className="text-[10px] text-slate-400 mt-0.5">{item.cost}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
