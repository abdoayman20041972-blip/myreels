import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { NotesFacade } from '../features/facade/NotesFacade';
import { strings } from '../ui/strings.ar';

/**
 * 8.1.2 — M5: a note draft must have a way out.
 *
 * The draft bar only offered «حفظ» and the trash, and the system back key
 * closed the WHOLE app (the facade gate exits from its list). Now:
 * - «إغلاق» discards the draft and returns to the list, saving nothing;
 * - the back key closes the draft first and only exits from the list.
 */
const mockSaveNotes = jest.fn();
jest.mock('../services/facadeNotesStore', () => ({
  loadFacadeNotes: jest.fn(async () => []),
  saveFacadeNotes: (...a: unknown[]) => mockSaveNotes(...a),
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

type Handler = () => boolean;

function captureBackHandlers(): Handler[] {
  const handlers: Handler[] = [];
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation(((_event: string, cb: Handler) => {
      handlers.push(cb);
      return { remove: () => undefined };
    }) as unknown as typeof BackHandler.addEventListener);
  return handlers;
}

describe('notes facade: leaving a draft (M5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('«إغلاق» returns to the list without saving', async () => {
    await render(<NotesFacade lockMethod="pin" />);
    await fireEvent.press(screen.getByLabelText(strings.facadeNotesNew));
    await fireEvent.changeText(
      screen.getByPlaceholderText(strings.facadeNotesTitleHint),
      'ملاحظة',
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText(strings.facadeNotesBodyHint),
      'نص لم يُحفظ',
    );
    await fireEvent.press(screen.getByText(strings.facadeNotesClose));

    // Back on the list: the title, search box and new-note button are there.
    expect(screen.getByText(strings.facadeNotesTitle)).toBeTruthy();
    expect(screen.getByPlaceholderText(strings.facadeNotesSearch)).toBeTruthy();
    // Nothing was written and no note card appeared.
    expect(mockSaveNotes).not.toHaveBeenCalled();
    expect(screen.queryByText('نص لم يُحفظ')).toBeNull();
  });

  it('the back key closes the draft (and does not exit the app)', async () => {
    const handlers = captureBackHandlers();
    await render(<NotesFacade lockMethod="pin" />);
    await fireEvent.press(screen.getByLabelText(strings.facadeNotesNew));
    expect(handlers.length).toBe(1);

    // The newest handler wins: it closes the draft and swallows the press.
    await act(async () => {
      expect(handlers[handlers.length - 1]()).toBe(true);
    });
    expect(screen.getByText(strings.facadeNotesTitle)).toBeTruthy();
  });

  it('from the list no draft handler is registered (the gate still exits)', async () => {
    const handlers = captureBackHandlers();
    await render(<NotesFacade lockMethod="pin" />);
    expect(handlers.length).toBe(0);
  });
});
