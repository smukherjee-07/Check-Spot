import { initializeDatabase } from './database.ts';
import { createRepositories } from './repositories.ts';

let repositoriesPromise: ReturnType<typeof initializeRepositories> | undefined;

function initializeRepositories() {
  return initializeDatabase().then(createRepositories);
}

export function getRepositories() {
  repositoriesPromise ??= initializeRepositories().catch((error: unknown) => {
    repositoriesPromise = undefined;
    throw error;
  });
  return repositoriesPromise;
}
