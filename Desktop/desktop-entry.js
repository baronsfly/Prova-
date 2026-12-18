try {
  require('./main');
} catch (error) {
  console.error(error.message);
  require('electron').app.exit(1);
}
