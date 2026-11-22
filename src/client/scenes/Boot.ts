import { Scene } from 'phaser';
import { STAGE1_ROUTE } from '../../shared/sim/route';
import { station } from '../../shared/stations';
import { CAST_IDS, SPRITES, THEMED, THEMES, assetUrl, castFiles, landmarkKey, themedKey } from '../art';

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
    // Landmarks only for the stations on this run's route.
    for (const def of STAGE1_ROUTE) {
      const art = station(def.id)?.landmark.art;
      if (!art) continue;
      for (const t of THEMES) this.load.image(landmarkKey(art, t), assetUrl(`${landmarkKey(art, t)}.png`));
    }
  }

  create() {
    this.scene.start('Drive');
  }
}
