import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyFontScaleToDocument, loadFontScalePreference } from './store/fontScaleStore';

applyFontScaleToDocument(loadFontScalePreference().scale);

createRoot(document.getElementById('root')!).render(<App />);
