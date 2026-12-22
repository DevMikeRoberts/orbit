import { useEffect } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";

/** Shifts the picture so its subject centres in the space the panel leaves free. */
export function usePanelOffset(panelWidth: number) {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const size = useThree((state) => state.size);

  useEffect(() => {
    const side = panelWidth < size.width * 0.5;
    camera.setViewOffset(
      size.width, size.height,
      side ? -panelWidth / 2 : 0, side ? 0 : size.height * 0.2,
      size.width, size.height,
    );
    return () => camera.clearViewOffset();
  }, [camera, size, panelWidth]);
}
