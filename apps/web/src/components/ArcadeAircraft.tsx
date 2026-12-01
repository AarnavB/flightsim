import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ArcadeSnapshot } from "../simulation/arcade-flight";
import { setAircraftModelOrientation } from "../rendering/aircraft-orientation";

type SnapshotRef = { current: ArcadeSnapshot | null };

declare global {
  interface Window {
    __FLIGHTSIM_SURFACE_POSE__?: {
      elevatorRad: number; leftAileronRad: number; rightAileronRad: number;
      rudderRad: number; flapRad: number;
    } | null;
  }
}

/** Articulated procedural high-wing aircraft. Hinge angles come from the worker snapshot. */
export function ArcadeAircraft({ snapshotRef }: { snapshotRef: SnapshotRef }) {
  const root = useRef<THREE.Group>(null);
  const propeller = useRef<THREE.Group>(null);
  const leftAileron = useRef<THREE.Group>(null);
  const rightAileron = useRef<THREE.Group>(null);
  const leftElevator = useRef<THREE.Group>(null);
  const rightElevator = useRef<THREE.Group>(null);
  const rudder = useRef<THREE.Group>(null);
  const leftFlap = useRef<THREE.Group>(null);
  const rightFlap = useRef<THREE.Group>(null);
  const targetQuaternion = useRef(new THREE.Quaternion());

  useFrame((_, delta) => {
    const snapshot = snapshotRef.current;
    if (!snapshot) return;
    if (root.current) {
      root.current.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
      setAircraftModelOrientation(targetQuaternion.current, snapshot.orientation);
      root.current.quaternion.copy(targetQuaternion.current);
    }
    const surfaces = snapshot.controlSurfaces;
    if (surfaces) {
      if (leftAileron.current) leftAileron.current.rotation.x = surfaces.leftAileronRad;
      if (rightAileron.current) rightAileron.current.rotation.x = surfaces.rightAileronRad;
      if (leftElevator.current) leftElevator.current.rotation.x = surfaces.elevatorRad;
      if (rightElevator.current) rightElevator.current.rotation.x = surfaces.elevatorRad;
      if (rudder.current) rudder.current.rotation.y = surfaces.rudderRad;
      if (leftFlap.current) leftFlap.current.rotation.x = surfaces.flapRad;
      if (rightFlap.current) rightFlap.current.rotation.x = surfaces.flapRad;
      if (import.meta.env.DEV) {
        window.__FLIGHTSIM_SURFACE_POSE__ = {
          elevatorRad: leftElevator.current?.rotation.x ?? 0,
          leftAileronRad: leftAileron.current?.rotation.x ?? 0,
          rightAileronRad: rightAileron.current?.rotation.x ?? 0,
          rudderRad: rudder.current?.rotation.y ?? 0,
          flapRad: leftFlap.current?.rotation.x ?? 0
        };
      }
    }
    if (propeller.current) {
      if (snapshot.powered) propeller.current.rotation.z += delta * (8 + snapshot.throttle * 42);
      else propeller.current.rotation.z += delta * 1.4;
    }
  });

  const white = "#dfe7e7";
  const trim = "#9aadb5";
  const glass = "#203c4c";
  const rubber = "#18222a";
  const hinge = "#52646b";

  return (
    <group ref={root} position={[0, 1.4, 420]}>
      {/* Fuselage: procedural educational exterior, not a scale model. */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <capsuleGeometry args={[0.38, 5.4, 5, 16]} />
        <meshStandardMaterial color={white} roughness={0.55} metalness={0.12} />
      </mesh>
      <mesh position={[0, 0.26, -2.25]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <coneGeometry args={[0.37, 1.25, 18]} />
        <meshStandardMaterial color="#e8eeee" roughness={0.48} metalness={0.15} />
      </mesh>

      {/* Main wing and tailplane remain fixed; trailing-edge surfaces pivot independently. */}
      <mesh position={[0, 0.72, 0.05]} castShadow receiveShadow>
        <boxGeometry args={[12.4, 0.2, 1.75]} />
        <meshStandardMaterial color={white} roughness={0.6} metalness={0.1} />
      </mesh>
      <mesh position={[0, 0.38, 2.62]} castShadow>
        <boxGeometry args={[3.7, 0.13, 0.62]} />
        <meshStandardMaterial color={white} roughness={0.6} />
      </mesh>

      {/* Wing hinge lines: the dark line is the fixed hinge, not an animated strut. */}
      {[-4.55, 4.55].map((x) => (
        <mesh key={"aileron-hinge-" + x} position={[x, 0.835, 0.42]}>
          <boxGeometry args={[2.18, 0.012, 0.025]} />
          <meshStandardMaterial color={hinge} roughness={0.7} />
        </mesh>
      ))}
      {[-2, 2].map((x) => (
        <mesh key={"flap-hinge-" + x} position={[x, 0.835, 0.42]}>
          <boxGeometry args={[2.46, 0.012, 0.025]} />
          <meshStandardMaterial color={hinge} roughness={0.7} />
        </mesh>
      ))}

      {/* Inboard flaps: hinge axis runs spanwise along X; positive rotation lowers trailing edge. */}
      <group ref={leftFlap} position={[-2, 0.835, 0.42]}>
        <mesh position={[0, 0, 0.255]} castShadow>
          <boxGeometry args={[2.42, 0.065, 0.51]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>
      <group ref={rightFlap} position={[2, 0.835, 0.42]}>
        <mesh position={[0, 0, 0.255]} castShadow>
          <boxGeometry args={[2.42, 0.065, 0.51]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>

      {/* Outboard ailerons: independent pivots and opposite deflection. */}
      <group ref={leftAileron} position={[-4.55, 0.835, 0.42]}>
        <mesh position={[0, 0, 0.255]} castShadow>
          <boxGeometry args={[2.12, 0.065, 0.51]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>
      <group ref={rightAileron} position={[4.55, 0.835, 0.42]}>
        <mesh position={[0, 0, 0.255]} castShadow>
          <boxGeometry args={[2.12, 0.065, 0.51]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>

      {/* Split left/right elevators share one authoritative deflection value. */}
      <group ref={leftElevator} position={[-0.95, 0.38, 2.93]}>
        <mesh position={[0, 0, 0.17]} castShadow>
          <boxGeometry args={[1.78, 0.06, 0.34]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>
      <group ref={rightElevator} position={[0.95, 0.38, 2.93]}>
        <mesh position={[0, 0, 0.17]} castShadow>
          <boxGeometry args={[1.78, 0.06, 0.34]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>

      {/* Vertical tail and independently hinged rudder. */}
      <mesh position={[0, 0.94, 2.7]} castShadow>
        <boxGeometry args={[0.18, 1.3, 0.55]} />
        <meshStandardMaterial color={white} roughness={0.58} />
      </mesh>
      <group ref={rudder} position={[0, 0.96, 2.975]}>
        <mesh position={[0, 0, 0.17]} castShadow>
          <boxGeometry args={[0.12, 1.02, 0.34]} />
          <meshStandardMaterial color={trim} roughness={0.58} />
        </mesh>
      </group>

      <mesh position={[0, 0.74, -1.25]} scale={[0.84, 0.57, 1.12]} castShadow>
        <sphereGeometry args={[1, 20, 14]} />
        <meshStandardMaterial color={glass} roughness={0.22} metalness={0.35} transparent opacity={0.88} />
      </mesh>
      <mesh position={[0.405, 0.34, 0.2]} rotation={[0, 0, Math.PI / 2]}>
        <boxGeometry args={[0.62, 0.025, 0.92]} />
        <meshStandardMaterial color={glass} metalness={0.25} roughness={0.28} />
      </mesh>
      <mesh position={[-0.405, 0.34, 0.2]} rotation={[0, 0, Math.PI / 2]}>
        <boxGeometry args={[0.62, 0.025, 0.92]} />
        <meshStandardMaterial color={glass} metalness={0.25} roughness={0.28} />
      </mesh>

      {[[-1.42, -0.7, 0.65], [1.42, -0.7, 0.65], [0, -0.55, -2.15]].map((p, index) => (
        <group key={index} position={p as [number, number, number]}>
          <mesh position={[0, 0.3, 0]} rotation={[0, 0, index === 2 ? 0.1 : -0.14]}>
            <cylinderGeometry args={[0.045, 0.045, 0.64, 8]} />
            <meshStandardMaterial color="#9eabb0" metalness={0.65} roughness={0.42} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.25, 0.25, 0.16, 16]} />
            <meshStandardMaterial color={rubber} roughness={0.92} />
          </mesh>
        </group>
      ))}

      <group ref={propeller} position={[0, 0.2, -3.78]}>
        <mesh>
          <cylinderGeometry args={[0.11, 0.11, 0.28, 14]} />
          <meshStandardMaterial color="#4f626b" metalness={0.75} roughness={0.25} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <boxGeometry args={[0.16, 2.25, 0.07]} />
          <meshStandardMaterial color="#252e34" metalness={0.55} roughness={0.36} />
        </mesh>
      </group>
      <mesh position={[6.12, 0.72, 0.02]}>
        <sphereGeometry args={[0.12, 8, 8]} />
        <meshBasicMaterial color="#70c9a4" />
      </mesh>
      <mesh position={[-6.12, 0.72, 0.02]}>
        <sphereGeometry args={[0.12, 8, 8]} />
        <meshBasicMaterial color="#d96e64" />
      </mesh>
    </group>
  );
}
