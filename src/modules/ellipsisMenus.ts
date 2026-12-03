import { state } from './store.ts';
import { render } from '../ui/render.tsx';

export const toggleEllipsisMenu = (key: string) => {
  state.openEllipsisMenu = state.openEllipsisMenu === key ? null : key;
  render();
};

export const closeEllipsisMenu = () => {
  if (state.openEllipsisMenu) {
    state.openEllipsisMenu = null;
    render();
  }
};
