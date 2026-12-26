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
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
