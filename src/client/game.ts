import * as Phaser from 'phaser';
import { AUTO, Game } from 'phaser';
import { Sound } from './audio';
import { RunState } from './run';
import { Boot } from './scenes/Boot';
import { Drive } from './scenes/Drive';
import { Hud } from './ui';

function start(): void {
  const app = document.getElementById('app');
  if (!app) return;

  const sound = new Sound();
  const drive = new Drive(sound, new RunState());
  const hud = new Hud(app, {
    onNotch: (n) => drive.setLever(n),
    onNext: () => drive.nextStop(),
    onRetryStop: () => drive.retryStop(),
    onRunAgain: () => drive.runAgain(),
    onMuteToggle: () => {
      sound.setMuted(!sound.isMuted);
      return sound.isMuted;
    },
    onFirstInput: () => sound.unlock(),
  });
  drive.attachHud(hud);

  const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    parent: 'game-container',
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: 480,
      height: 270,
    },
    scene: [Boot, drive],
  };
  new Game(config);

  // Keyboard backup: W/↑ releases one notch, S/↓ adds one, Space = EB,
  // Enter = next stop / run again, R = retry this stop.
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        drive.nudgeLever(-1);
        break;
      case 'KeyS':
      case 'ArrowDown':
        drive.nudgeLever(1);
        break;
      case 'Space':
        drive.emergency();
        break;
      case 'Enter':
        if (drive.resultShown) drive.advance();
        break;
      case 'KeyR':
        drive.retryStop();
        break;
      default:
        return;
    }
    e.preventDefault();
  });
}

document.addEventListener('DOMContentLoaded', start);
