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
