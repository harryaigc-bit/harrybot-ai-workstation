/** U2 of the 作品集: the page-by-page navigation over the shared production store. */
import { PortfolioNavigation } from './portfolio-navigation-view';
import { usePortfolio } from './PortfolioProvider';

export function PortfolioU2(): React.ReactElement {
  const { store, state, activePackName, setActivePackName, listMemory } = usePortfolio();
  return (
    <PortfolioNavigation
      state={state}
      store={store}
      packSelection={{ name: activePackName, setName: setActivePackName }}
      listMemory={listMemory}
    />
  );
}
