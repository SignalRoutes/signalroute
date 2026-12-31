require('dotenv').config();

for (const variable of ['DATABASE_URL', 'JWT_SECRET']) {
  if (!process.env[variable]) throw new Error(`Variable manquante dans .env : ${variable}`);
}

const app = require('./app');
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`API démarrée sur http://localhost:${port}`));
