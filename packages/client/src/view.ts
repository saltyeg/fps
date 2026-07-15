export const rightHandedCameraRotation = (
  yaw: number,
  pitch: number,
): Readonly<{ x: number; y: number; z: 0 }> => ({
  x: -pitch,
  y: yaw + Math.PI,
  z: 0,
});
