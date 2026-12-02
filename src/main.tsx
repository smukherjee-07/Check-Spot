import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import { getRepositories } from './db/runtime';
import './styles/global.css';

void getRepositories().catch((error: unknown) => {
  console.error('Could not initialize local storage. Existing data was not changed.', error);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
