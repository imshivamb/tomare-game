import { Scene } from 'phaser';
import { LANDMARKS, SPRITES, THEMED, THEMES, assetUrl, landmarkKey, themedKey } from '../art';

export class Boot extends Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    for (const s of Object.values(SPRITES)) this.load.image(s.key, assetUrl(s.file));
    for (const base of Object.values(THEMED)) {
      for (const t of THEMES) this.load.image(themedKey(base, t), assetUrl(`${themedKey(base, t)}.png`));
    }
    for (const id of Object.keys(LANDMARKS)) {
      for (const t of THEMES) this.load.image(landmarkKey(id, t), assetUrl(`${landmarkKey(id, t)}.png`));
    }
  }

  create() {
    this.scene.start('Drive');
  }
}
