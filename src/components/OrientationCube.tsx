import React, { useRef } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { Edges } from "@react-three/drei/core/Edges";
import { OrbitControls } from "@react-three/drei/core/OrbitControls";
import MiraSim from "../assets/MIRA symbol W.png";

interface OrientationCubeProps {
  roll: number;
  pitch: number;
  yaw: number;
  espLed: boolean;
  unoLed: boolean;
}

const OrientationCube: React.FC<OrientationCubeProps> = ({
  roll,
  pitch,
  yaw,
  espLed,
  unoLed,
}) => {
  const ref = useRef<THREE.Group>(null!);
  const targetQuaternionRef = useRef(new THREE.Quaternion());
  const logoTex = useLoader(THREE.TextureLoader, MiraSim);
  logoTex.flipY = false;

  useFrame((_, delta) => {
    if (!ref.current) return;
    if (![roll, pitch, yaw].every(Number.isFinite)) return;

    targetQuaternionRef.current.setFromEuler(
      new THREE.Euler(
        (pitch * Math.PI) / 180,
        (-yaw * Math.PI) / 180,
        (-roll * Math.PI) / 180,
        "XYZ",
      ),
    );

    const alpha = 1 - Math.exp(-Math.min(9.5 * delta, 2.0));
    ref.current.quaternion.slerp(targetQuaternionRef.current, Math.min(alpha, 0.92));
  });

  return (
    <group ref={ref}>
      <mesh>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          attach="material-0"
          map={logoTex}
          toneMapped={false}
          transparent={true}
        />
        <meshStandardMaterial
          attach="material-1"
          transparent={true}
          opacity={unoLed ? 1 : 0.3}
          emissive={unoLed ? "#ecfda179" : "#00000083"}
          emissiveIntensity={unoLed ? 1 : 0.1}
        />
        <meshStandardMaterial
          attach="material-2"
          transparent={true}
          opacity={unoLed ? 1 : 0.3}
          emissive={unoLed ? "#ecfda179" : "#00000083"}
          emissiveIntensity={unoLed ? 1 : 0.1}
        />
        <meshStandardMaterial
          attach="material-3"
          transparent={true}
          opacity={unoLed ? 1 : 0.3}
          emissive={unoLed ? "#ecfda179" : "#00000083"}
          emissiveIntensity={unoLed ? 1 : 0.1}
        />
        <meshStandardMaterial
          attach="material-4"
          transparent={true}
          opacity={unoLed ? 1 : 0.3}
          emissive={unoLed ? "#ecfda179" : "#00000083"}
          emissiveIntensity={unoLed ? 1 : 0.1}
        />
        <meshStandardMaterial
          attach="material-5"
          transparent={true}
          opacity={unoLed ? 1 : 0.3}
          emissive={unoLed ? "#ecfda179" : "#00000083"}
          emissiveIntensity={unoLed ? 1 : 0.1}
        />
        <Edges scale={1.01} transparent color="white" />
      </mesh>

      <mesh position={[0, 0.5, 0]}>
        <boxGeometry args={[0.8, 0.1, 0.8]} />
        <meshStandardMaterial color="#003366" />
        <Edges scale={1.01} transparent color="white" />
      </mesh>

      <mesh position={[-0.5, 0, 0]}>
        <sphereGeometry args={[0.3, 16, 16]} />
        <meshStandardMaterial
          transparent={true}
          opacity={espLed ? 1 : 0}
          emissive={espLed ? "lime" : "#ffffff0"}
          emissiveIntensity={espLed ? 1 : 0.1}
        />
      </mesh>

      <axesHelper args={[2]} />
      <OrbitControls enablePan={false} />
    </group>
  );
};

export default OrientationCube;
