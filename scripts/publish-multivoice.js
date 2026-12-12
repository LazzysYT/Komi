import('./publish-multivoice.mjs').then(({ run }) => run()).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
