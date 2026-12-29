// Short-lived light: words and numbers that float up from the playfield, and the glow behind a big one.
import { AdditiveBlending, type Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Texture } from 'three';
import { glow, pop } from './textures.ts';

const LIFE = 1.2;

interface Pop {
  label: Mesh<PlaneGeometry, MeshBasicMaterial>;
  halo: Mesh<PlaneGeometry, MeshBasicMaterial>;
  age: number;
  y: number;
  size: number;
}

export class Pops {
  private readonly labels = new Map<string, Texture>();
  private readonly pool: Pop[] = [];

  constructor(parent: Group) {
    const light = glow();
    const blank = this.label('100', false);
    const plane = new PlaneGeometry(1, 1);
    for (let i = 0; i < 8; i++) {
      const flat = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
      const label = new Mesh(plane, new MeshBasicMaterial({ ...flat, map: blank }));
      const halo = new Mesh(plane, new MeshBasicMaterial({ ...flat, map: light, blending: AdditiveBlending }));
      label.renderOrder = 11;
      halo.renderOrder = 10;
      label.visible = halo.visible = false;
      parent.add(label, halo);
      this.pool.push({ label, halo, age: LIFE, y: 0, size: 1 });
    }
  }

  /** `size` 1 is a plain hit; from 1.3 on it shines. */
  show(text: string, x: number, y: number, size = 1): void {
    const item = this.pool.reduce((oldest, candidate) => (candidate.age > oldest.age ? candidate : oldest));
    item.age = 0;
    item.y = y;
    item.size = size;
    item.label.material.map = this.label(text, size >= 1.3);
    // Keep the whole label inside the case.
    const room = 3.7 - size * 0.9;
    item.label.position.set(Math.max(-room, Math.min(room, x)), y, 0.95);
    item.halo.position.set(x, y, 0.6);
  }

  private label(text: string, big: boolean): Texture {
    const key = `${text}${big}`;
    let texture = this.labels.get(key);
    if (!texture) this.labels.set(key, (texture = pop(text, big)));
    // Every bonus reads differently; only the latest labels are worth keeping.
    if (this.labels.size > 40) {
      const [oldest, old] = this.labels.entries().next().value!;
      old.dispose();
      this.labels.delete(oldest);
    }
    return texture;
  }

  update(elapsed: number): void {
    for (const item of this.pool) {
      const { label, halo } = item;
      item.age += elapsed;
      label.visible = halo.visible = item.age < LIFE;
      if (!label.visible) continue;
      const share = item.age / LIFE;
      // Springs up past its size, then settles and drifts.
      const spring = 1 - Math.exp(-share * 16) * Math.cos(share * 26);
      const scale = Math.max(0.01, item.size * spring);
      label.scale.set(1.9 * scale, 0.554 * scale, 1);
      label.position.y = item.y + 0.4 + share * 0.6;
      label.material.opacity = Math.min(1, (1 - share) * 3.2);
      halo.scale.setScalar(item.size * (1.1 + share * 1.6));
      halo.material.opacity = (1 - share) ** 2 * (item.size >= 1.3 ? 0.9 : 0.3);
    }
  }
}
