import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { TEST_AIRPORTS } from "../simulation/navigation";

interface BuildingPlacement {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: string;
}

function createCityBuildings(): BuildingPlacement[] {
  const result: BuildingPlacement[] = [];
  let seed = 0x41b37;
  const random = () => {
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let z = -1_050; z >= -6_500; z -= 300) {
    for (let x = -2_700; x <= 2_700; x += 330) {
      const airportBuffer = Math.abs(z - 420) < 1_150 || Math.abs(z + 7_580) < 1_250;
      const onRoad = Math.abs(((x + 2_700) % 990) - 495) < 85 ||
        Math.abs(((Math.abs(z) - 1_050) % 900) - 450) < 95;
      const parkBlock = (x > 500 && x < 1_250 && z < -3_000 && z > -4_000);
      if (airportBuffer || onRoad || parkBlock || random() < 0.16) continue;
      const height = 12 + Math.round(random() * 58);
      result.push({
        x: x + (random() - 0.5) * 90,
        z: z + (random() - 0.5) * 80,
        width: 68 + random() * 100,
        depth: 65 + random() * 95,
        height,
        color: ["#65757c", "#77858a", "#8a9290", "#52666d", "#9a9b91"][Math.floor(random() * 5)]
      });
    }
  }
  return result;
}

function CityBuildings() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const buildings = useMemo(createCityBuildings, []);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const transform = new THREE.Object3D();
    buildings.forEach((building, index) => {
      transform.position.set(building.x, building.height / 2, building.z);
      transform.scale.set(building.width, building.height, building.depth);
      transform.updateMatrix();
      mesh.current!.setMatrixAt(index, transform.matrix);
      mesh.current!.setColorAt(index, new THREE.Color(building.color));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [buildings]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, buildings.length]} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.92} metalness={0.02} />
    </instancedMesh>
  );
}

function RunwayMarkingInstances({ centerZ, width, length, dashCount }: {
  centerZ: number;
  width: number;
  length: number;
  dashCount: number;
}) {
  const centerMarksRef = useRef<THREE.InstancedMesh>(null);
  const thresholdMarksRef = useRef<THREE.InstancedMesh>(null);
  const centerMarks = useMemo(() => Array.from({ length: dashCount }, (_, index) => ({
    x: 0,
    y: 0.095,
    z: centerZ + (index - (dashCount - 1) / 2) * 72,
    width: 0.55,
    height: 0.025,
    depth: 33
  })), [centerZ, dashCount]);
  const thresholdMarks = useMemo(() => [-1, 1].flatMap(side =>
    Array.from({ length: 8 }, (_, index) => ({
      x: (index - 3.5) * (width / 10),
      y: 0.10,
      z: centerZ + side * (length / 2 - 65),
      width: 1.5,
      height: 0.025,
      depth: 22
    }))
  ), [centerZ, width, length]);

  useLayoutEffect(() => {
    const object = new THREE.Object3D();
    if (centerMarksRef.current) {
      centerMarks.forEach((mark, index) => {
        object.position.set(mark.x, mark.y, mark.z);
        object.scale.set(mark.width, mark.height, mark.depth);
        object.updateMatrix();
        centerMarksRef.current!.setMatrixAt(index, object.matrix);
      });
      centerMarksRef.current.instanceMatrix.needsUpdate = true;
      centerMarksRef.current.computeBoundingSphere();
    }
    if (thresholdMarksRef.current) {
      thresholdMarks.forEach((mark, index) => {
        object.position.set(mark.x, mark.y, mark.z);
        object.scale.set(mark.width, mark.height, mark.depth);
        object.updateMatrix();
        thresholdMarksRef.current!.setMatrixAt(index, object.matrix);
      });
      thresholdMarksRef.current.instanceMatrix.needsUpdate = true;
      thresholdMarksRef.current.computeBoundingSphere();
    }
  }, [centerMarks, thresholdMarks]);

  return (
    <>
      <instancedMesh ref={centerMarksRef} args={[undefined, undefined, centerMarks.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#e8e8dc" roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={thresholdMarksRef} args={[undefined, undefined, thresholdMarks.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#f0f0e8" roughness={0.7} />
      </instancedMesh>
    </>
  );
}

function Airport({ airportIndex }: { airportIndex: 0 | 1 }) {
  const airport = TEST_AIRPORTS[airportIndex];
  const large = airportIndex === 1;
  const width = airport.runwayWidthM;
  const length = airport.runwayLengthM;
  const centerZ = airport.position.z;
  const terminalX = large ? 300 : 245;
  const terminalZ = centerZ + 540;
  const dashCount = large ? 23 : 20;

  return (
    <group>
      <mesh position={[0, -0.035, centerZ]} receiveShadow>
        <boxGeometry args={[width, 0.22, length]} />
        <meshStandardMaterial color="#303b43" roughness={0.94} />
      </mesh>
      {[-1, 1].map(side => (
        <mesh key={"edge-" + side} position={[side * (width / 2 - 2.2), 0.09, centerZ]}>
          <boxGeometry args={[0.45, 0.025, length - 30]} />
          <meshStandardMaterial color="#e5e8df" roughness={0.75} />
        </mesh>
      ))}
      <RunwayMarkingInstances centerZ={centerZ} width={width} length={length} dashCount={dashCount} />
      <mesh position={[terminalX * 0.42, -0.015, terminalZ - 100]}>
        <boxGeometry args={[24, 0.16, 520]} />
        <meshStandardMaterial color="#424e55" roughness={0.9} />
      </mesh>
      <mesh position={[terminalX / 2, 0.005, terminalZ - 100]}>
        <boxGeometry args={[terminalX, 0.14, 22]} />
        <meshStandardMaterial color="#424e55" roughness={0.9} />
      </mesh>
      <mesh position={[terminalX, 0.08, terminalZ]}>
        <boxGeometry args={[large ? 190 : 150, 0.18, 175]} />
        <meshStandardMaterial color="#454f55" roughness={0.9} />
      </mesh>
      <mesh position={[terminalX, large ? 13 : 9, terminalZ]}>
        <boxGeometry args={[large ? 110 : 86, large ? 26 : 18, large ? 70 : 58]} />
        <meshStandardMaterial color={large ? "#a1a9a8" : "#929e9d"} roughness={0.78} />
      </mesh>
      <mesh position={[terminalX + 86, large ? 30 : 22, terminalZ - 42]}>
        <boxGeometry args={[large ? 16 : 12, large ? 60 : 44, large ? 16 : 12]} />
        <meshStandardMaterial color="#64757a" roughness={0.65} />
      </mesh>
      <mesh position={[terminalX + 86, large ? 61 : 45, terminalZ - 42]}>
        <boxGeometry args={[large ? 18 : 14, 2, large ? 18 : 14]} />
        <meshStandardMaterial emissive="#8cc4d2" emissiveIntensity={0.9} color="#b9e7ed" />
      </mesh>
      {[-1, 1].map(side => (
        <mesh key={"beacon-" + side} position={[side * (width / 2 + 6), 0.18, centerZ + length / 2 - 20]}>
          <boxGeometry args={[0.55, 0.35, 0.55]} />
          <meshBasicMaterial color={side < 0 ? "#e1a56c" : "#7dd3b0"} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Lightweight, fictional city fixture used while the regional DEM/OSM pack is
 * intentionally offline. It contains two synthetic north/south airports and
 * a visible direct route corridor between them.
 */
export function TestCityEnvironment() {
  const roadCoordinates = useMemo(() => {
    const roads: Array<{ x: number; z: number; width: number; length: number; rotation?: number }> = [];
    for (let x = -3_300; x <= 3_300; x += 990) roads.push({ x, z: -3_650, width: 22, length: 6_200 });
    for (let z = -6_650; z <= -950; z += 900) roads.push({ x: 0, z, width: 6_600, length: 24 });
    return roads;
  }, []);

  return (
    <group>
      <mesh position={[0, -0.22, -3_500]} receiveShadow>
        <boxGeometry args={[11_800, 0.32, 11_900]} />
        <meshStandardMaterial color="#617469" roughness={1} />
      </mesh>

      {roadCoordinates.map((road, index) => (
        <mesh key={"road-" + index} position={[road.x, 0.06, road.z]} rotation={[0, road.rotation ?? 0, 0]}>
          <boxGeometry args={[road.width, 0.08, road.length]} />
          <meshStandardMaterial color="#3b474b" roughness={0.95} />
        </mesh>
      ))}
      {Array.from({ length: 7 }, (_, index) => (
        <mesh key={"park-" + index} position={[-1_650 + (index % 3) * 1_150, 0.03, -1_550 - Math.floor(index / 3) * 1_850]}>
          <boxGeometry args={[380, 0.06, 310]} />
          <meshStandardMaterial color="#718a6e" roughness={1} />
        </mesh>
      ))}
      <mesh position={[-2_100, 0.025, -3_800]} rotation={[0, -0.14, 0]}>
        <boxGeometry args={[42, 0.04, 5_100]} />
        <meshStandardMaterial color="#4f8290" roughness={0.42} metalness={0.05} />
      </mesh>

      <CityBuildings />
      <Airport airportIndex={0} />
      <Airport airportIndex={1} />

      {/* Cyan route corridor is deliberately offset from the runway centreline. */}
      <mesh position={[105, 0.045, (TEST_AIRPORTS[0].position.z + TEST_AIRPORTS[1].position.z) / 2]}>
        <boxGeometry args={[2.2, 0.035, 7_700]} />
        <meshBasicMaterial color="#66c8d9" transparent opacity={0.65} />
      </mesh>
      <mesh position={[0, 0.12, 420 + 850]}>
        <boxGeometry args={[14, 0.04, 2]} />
        <meshBasicMaterial color="#d6e7eb" />
      </mesh>
    </group>
  );
}

