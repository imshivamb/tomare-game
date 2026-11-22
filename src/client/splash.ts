import { navigateTo, requestExpandedMode } from '@devvit/web/client';
import { applyCssTokens } from '../shared/theme';
import { requestIntro } from './hints';

applyCssTokens(document.documentElement);

const docsLink = document.getElementById('docs-link') as HTMLDivElement;
const playtestLink = document.getElementById('playtest-link') as HTMLDivElement;
const discordLink = document.getElementById('discord-link') as HTMLDivElement;
const startButton = document.getElementById('start-button') as HTMLButtonElement;

startButton.addEventListener('click', (e) => {
  requestExpandedMode(e, 'game');
});

// "?": open the game with the how-to-play card first.
const helpButton = document.getElementById('help-button') as HTMLButtonElement;
helpButton.addEventListener('click', (e) => {
  requestIntro();
  requestExpandedMode(e, 'game');
});

docsLink.addEventListener('click', () => {
  navigateTo('https://developers.reddit.com/docs');
});

playtestLink.addEventListener('click', () => {
  navigateTo('https://www.reddit.com/r/Devvit');
});

discordLink.addEventListener('click', () => {
  navigateTo('https://discord.com/invite/R7yu2wh9Qz');
});

const titleElement = document.getElementById('title') as HTMLHeadingElement;

function init() {
  titleElement.textContent = 'Tomare!';
}

init();
