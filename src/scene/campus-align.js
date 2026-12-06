export const CAMPUS_MODEL_URL = "/assets/map.glb";

export const CAMPUS_ANCHORS = {
  buildingB: {
    model: { x: 0.0, y: 2.5 },
    meter: { x: -5, y: 30 },
  },
  buildingC: {
    model: { x: -2.7, y: 4.42 },
    meter: { x: 74, y: 30 },
  },
};

export const Y_GROUND = 0;
export const SCALE_Z = 36;

export function resolveCampusAlignment(anchors = CAMPUS_ANCHORS) {
  const from = anchors.buildingB;
  const to = anchors.buildingC;
  const modelX = to.model.x - from.model.x;
  const modelY = to.model.y - from.model.y;
  const meterX = to.meter.x - from.meter.x;
  const meterY = to.meter.y - from.meter.y;
  const modelLength = Math.hypot(modelX, modelY);
  const meterLength = Math.hypot(meterX, meterY);
  const rotationY = Math.atan2(meterY, meterX) - Math.atan2(modelY, modelX);
  const scaleXY = meterLength / modelLength;
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  const rotatedX = scaleXY * (from.model.x * cos - from.model.y * sin);
  const rotatedY = scaleXY * (from.model.x * sin + from.model.y * cos);
  return {
    rotationY,
    scale: { x: scaleXY, y: SCALE_Z, z: -scaleXY },
    position: {
      x: from.meter.x - rotatedX,
      y: -Y_GROUND * SCALE_Z,
      z: -(from.meter.y - rotatedY),
    },
    yGround: Y_GROUND,
    modelUrl: CAMPUS_MODEL_URL,
  };
}

export function modelPointToThree(alignment, x, y, z) {
  const cos = Math.cos(alignment.rotationY);
  const sin = Math.sin(alignment.rotationY);
  const sx = alignment.scale.x * x;
  const sy = alignment.scale.y * y;
  const sz = alignment.scale.z * z;
  return {
    x: sx * cos + sz * sin + alignment.position.x,
    y: sy + alignment.position.y,
    z: -sx * sin + sz * cos + alignment.position.z,
  };
}
