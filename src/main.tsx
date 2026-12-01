import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {startNetlifyBrandingRemover} from './utils/netlifyCleaner';

startNetlifyBrandingRemover();

createRoot(document.getElementById('root')!).render(<App />);
