import { Scene } from 'phaser';
import { station } from '../../shared/stations';
import { BOOT, CAST_IDS, SPRITES, THEMED, THEMES, assetUrl, castFiles, landmarkKey, themedKey } from '../art';

export class Boot extends Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    for (const s of Object.values(SPRITES)) this.load.image(s.key, assetUrl(s.file));
    for (const base of Object.values(THEMED)) {
      for (const t of THEMES) this.load.image(themedKey(base, t), assetUrl(`${themedKey(base, t)}.png`));
    }
    for (const c of CAST_IDS) for (const f of castFiles(c)) this.load.image(f.key, assetUrl(f.file));
    // Landmarks only for the stations on today's route.
    for (const id of BOOT.stations) {
      const art = station(id)?.landmark.art;
      if (!art) continue;
      for (const t of THEMES) this.load.image(landmarkKey(art, t), assetUrl(`${landmarkKey(art, t)}.png`));
    }
  }

  create() {
    this.scene.start('Drive');
  }
}
