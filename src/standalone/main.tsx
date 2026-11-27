import { createRoot } from 'react-dom/client';
import theme from '../styles/theme.css?inline';
import { RemPanel } from '../components/RemPanel';

const rootElement = document.getElementById('root');
if (rootElement) {
  const shadow = rootElement.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = theme;
  const mountPoint = document.createElement('div');
  mountPoint.id = 'rem-mount';
  mountPoint.style.height = '100%';
  shadow.append(style, mountPoint);
  createRoot(mountPoint).render(<RemPanel mode="page" />);
}
