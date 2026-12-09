const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MODEL_VERSION, canForecast, predict } = require('../app.js');

const filename = process.argv[2] || path.join(__dirname, '../data/football.json');
const bytes = fs.readFileSync(filename);
const snapshot = JSON.parse(bytes);
const reference = {
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  updatedAt: snapshot.updatedAt,
};
const markets = new Set(['1X2', 'Goles', 'BTTS']);
const result = {};
for (const match of snapshot.matches || []) {
  const startedAt = Date.now();
  if (!canForecast(match, snapshot, startedAt)) continue;
  const forecast = predict(match, snapshot, markets);
  const completedAt = Date.now();
  if (!canForecast(match, snapshot, completedAt) || forecast.error) continue;
  result[String(match.id)] = {
    id: match.id, league: match.league, utcDate: match.utcDate,
    homeId: match.home?.id, awayId: match.away?.id,
    homeName: match.home?.name, awayName: match.away?.name,
    model: MODEL_VERSION,
    capturedAt: new Date(completedAt).toISOString(),
    snapshot: reference,
    predictions: Object.fromEntries(forecast.selected.map(({name, p}) => [name, Number(p.toFixed(6))])),
    distributions: Object.fromEntries(forecast.candidates.map(({name, p}) => [name, p])),
    result: null,
  };
}
process.stdout.write(JSON.stringify(result));
