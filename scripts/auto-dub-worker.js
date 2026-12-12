import('./auto-dub-worker.mjs').then(({run}) => run()).catch(error => {
  console.error('Auto dubs:', error.message);
  process.exitCode = 1;
});
