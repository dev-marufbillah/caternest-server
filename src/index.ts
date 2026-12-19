import { app } from './app.js';
import { config } from './config.js';
import { connectDatabase } from './db.js';
await connectDatabase();
app.listen(config.PORT, '0.0.0.0', () => console.log(`CaterNest API listening on ${config.PORT}`));
