import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { usePresetMessageMutations } from '../usePresetMessages';

type Refresh = (context: { args: unknown; result: unknown }) => readonly string[];
type MutationOptions = { refresh?: readonly string[] | Refresh };

const mockMutationOptions: Record<string, MutationOptions | undefined> = {};

jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
jest.mock('@/frontend/data', () => ({
  useMutation: (method: string, path: string, options?: MutationOptions) => {
    mockMutationOptions[`${method} ${path}`] = options;
    return { error: undefined, isLoading: false, trigger: jest.fn() };
  },
  useQuery: jest.fn(),
}));

function renderMutations() {
  let renderer!: ReactTestRenderer;
  let mutations!: ReturnType<typeof usePresetMessageMutations>;
  function Probe() {
    mutations = usePresetMessageMutations();
    return null;
  }
  act(() => {
    renderer = create(<Probe />);
  });
  return { mutations, renderer };
}

function updateRefresh(): Refresh {
  const refresh = mockMutationOptions['PATCH /preset-messages/:id']?.refresh;
  if (typeof refresh !== 'function') {
    throw new Error('The update mutation must derive its refresh paths from its arguments');
  }
  return refresh;
}

describe('usePresetMessageMutations', () => {
  it('refreshes the edited record next to the list after an update', () => {
    const { renderer } = renderMutations();

    const refresh = updateRefresh();
    expect(refresh({ args: { params: { id: 'pm-1' } }, result: {} })).toEqual([
      '/preset-messages',
      '/preset-messages/pm-1',
    ]);
    expect(refresh({ args: undefined, result: {} })).toEqual(['/preset-messages']);
    act(() => renderer.unmount());
  });

  it('only refreshes the list after a create', () => {
    const { renderer } = renderMutations();

    expect(mockMutationOptions['POST /preset-messages']?.refresh).toEqual(['/preset-messages']);
    act(() => renderer.unmount());
  });
});
