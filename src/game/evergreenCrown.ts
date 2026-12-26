import * as THREE from 'three';

/** A compact, layered evergreen branch whorl for instanced distant trees. */
export function createEvergreenCrown(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  type Point = [number, number, number];
  const point = (angle: number, radius: number, y: number): Point =>
    [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
  const triangle = (a: Point, b: Point, c: Point, shades: [number, number, number]) => {
    positions.push(...a, ...b, ...c);
    for (const shade of shades) colors.push(shade, shade, shade);
  };
  const count = 9;
  for (let i = 0; i < count; i++) {
    const angle = i * Math.PI * 2 / count;
    const width = Math.PI / count;
    const variation = Math.sin(i * 2.41 + 0.6);
    const apex: Point = [0, 1.325, 0];
    const ridge = point(angle, 0.59 + variation * 0.04, 0.12);
    const left = point(angle - width * 0.91, 0.89 + variation * 0.06, -0.69);
    const right = point(angle + width * 0.91, 0.89 + variation * 0.06, -0.69);
    const tip = point(angle, 1.28 + variation * 0.12, -1.18 + variation * 0.13);
    triangle(apex, left, ridge, [1, 0.73, 0.98]);
    triangle(apex, ridge, right, [1, 0.98, 0.73]);
    triangle(ridge, left, tip, [0.98, 0.73, 0.78]);
    triangle(ridge, tip, right, [0.98, 0.78, 0.73]);
    // Fill the inner crown so gaps between branch tips do not expose the trunk.
    triangle(apex, point(angle - width, 0.72, -0.81), point(angle + width, 0.72, -0.81), [0.92, 0.65, 0.65]);
    // Smaller branch sprays break up the continuous cone silhouette. They
    // share this geometry across the grove through instancing.
    for (const side of [-1, 1]) {
      const root = point(angle + side * width * 0.12, 0.48, -0.12);
      const ridge = point(angle + side * width * 0.58, 0.91, -0.48 + variation * 0.04);
      const outer = point(angle + side * width * 1.03, 0.95, -0.76);
      const tip = point(angle + side * width * 0.87, 1.24 + variation * 0.07, -1.03);
      triangle(root, outer, ridge, [0.9, 0.66, 0.95]);
      triangle(ridge, outer, tip, [0.95, 0.66, 0.76]);
      triangle(root, ridge, tip, [0.9, 0.95, 0.76]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Blend each facet toward the outward crown normal for softer foliage
  // lighting while retaining the branch ridges.
  const pos = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const face = new THREE.Vector3(), radial = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    face.fromBufferAttribute(normal, i);
    radial.set(pos.getX(i), 0.55, pos.getZ(i)).normalize();
    if (face.dot(radial) < 0) radial.negate();
    face.lerp(radial, 0.48).normalize();
    normal.setXYZ(i, face.x, face.y, face.z);
  }
  geometry.computeBoundingSphere();
  return geometry;
}
