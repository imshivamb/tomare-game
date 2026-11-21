import { Scene } from 'phaser';
import { SPRITES, THEMED, THEMES, assetUrl, themedKey } from '../art';

export class Boot extends Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    for (const s of Object.values(SPRITES)) this.load.image(s.key, assetUrl(s.file));
    for (const base of Object.values(THEMED)) {
      for (const t of THEMES) this.load.image(themedKey(base, t), assetUrl(`${themedKey(base, t)}.png`));
    }
  }

  create() {
    this.scene.start('Drive');
  }
}
