import mongoose from 'mongoose';

/**
 * Runs once before the test suite: drops ONLY the dedicated test database.
 * The database name must end in "_test" as a safety rail against wiping dev data.
 */
const DEFAULT_TEST_URI = 'mongodb://127.0.0.1:27018/vendora_test?replicaSet=rs0';

export function resolveTestMongoUri() {
  const uri = process.env.TEST_MONGODB_URI || DEFAULT_TEST_URI;
  let dbName;
  try {
    dbName = new URL(uri.replace('mongodb://', 'http://').replace('mongodb+srv://', 'http://')).pathname.replace(/^\//, '');
  } catch {
    dbName = '';
  }
  if (!/_test(\?|$)/.test(dbName)) {
    throw new Error(`Refusing to run tests against database "${dbName}": the database name must end with "_test".`);
  }
  return uri;
}

export default async function globalSetup() {
  const uri = resolveTestMongoUri();
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000 }).asPromise();
  try {
    await conn.dropDatabase();
  } finally {
    await conn.close();
  }
}
