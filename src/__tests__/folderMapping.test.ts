import {
  UNSORTED_DISPLAY_NAME,
  UNSORTED_FOLDER_ID,
  mapAlbumTitleToDisplayName,
} from '../domain/folderMapping';

describe('folderMapping', () => {
  it('maps tiktok (case-insensitive)', () => {
    expect(mapAlbumTitleToDisplayName('TikTok')).toBe('TikTok');
    expect(mapAlbumTitleToDisplayName('tiktok_downloads')).toBe('TikTok');
    expect(mapAlbumTitleToDisplayName('TIKTOK')).toBe('TikTok');
  });

  it('maps whatsapp', () => {
    expect(mapAlbumTitleToDisplayName('WhatsApp Video')).toBe('واتساب');
  });

  it('maps instagram', () => {
    expect(mapAlbumTitleToDisplayName('Instagram')).toBe('إنستجرام');
  });

  it('maps facebook and fb', () => {
    expect(mapAlbumTitleToDisplayName('Facebook')).toBe('فيسبوك');
    expect(mapAlbumTitleToDisplayName('FB Downloads')).toBe('فيسبوك');
  });

  it('maps telegram', () => {
    expect(mapAlbumTitleToDisplayName('Telegram')).toBe('تليجرام');
  });

  it('maps youtube / snaptube / vidmate', () => {
    expect(mapAlbumTitleToDisplayName('YouTube')).toBe('يوتيوب / تحميلات');
    expect(mapAlbumTitleToDisplayName('SnapTube Video')).toBe('يوتيوب / تحميلات');
    expect(mapAlbumTitleToDisplayName('VidMate')).toBe('يوتيوب / تحميلات');
  });

  it('maps twitter and exact x', () => {
    expect(mapAlbumTitleToDisplayName('Twitter')).toBe('X');
    expect(mapAlbumTitleToDisplayName('X')).toBe('X');
    // single letter 'x' is exact-only to avoid nonsense contains-matches
    expect(mapAlbumTitleToDisplayName('Xbox')).toBe('Xbox');
  });

  it('maps snapchat', () => {
    expect(mapAlbumTitleToDisplayName('Snapchat')).toBe('سناب شات');
  });

  it('maps camera / dcim', () => {
    expect(mapAlbumTitleToDisplayName('Camera')).toBe('الكاميرا');
    expect(mapAlbumTitleToDisplayName('DCIM')).toBe('الكاميرا');
  });

  it('maps download', () => {
    expect(mapAlbumTitleToDisplayName('Download')).toBe('التحميلات');
    expect(mapAlbumTitleToDisplayName('Downloads')).toBe('التحميلات');
  });

  it('maps screen recordings', () => {
    expect(mapAlbumTitleToDisplayName('Screenrecord')).toBe('تسجيل الشاشة');
    expect(mapAlbumTitleToDisplayName('Screen Record')).toBe('تسجيل الشاشة');
  });

  it('maps movies', () => {
    expect(mapAlbumTitleToDisplayName('Movies')).toBe('أفلام');
  });

  it('unknown album title is returned as-is', () => {
    expect(mapAlbumTitleToDisplayName('My Trips')).toBe('My Trips');
  });

  it('empty title maps to nothing; the unsorted pseudo folder carries the Arabic name', () => {
    expect(mapAlbumTitleToDisplayName('')).toBe('');
    expect(UNSORTED_DISPLAY_NAME).toBe('غير مصنف');
    expect(UNSORTED_FOLDER_ID).toBe('unsorted');
  });

  it('trims whitespace before matching', () => {
    expect(mapAlbumTitleToDisplayName('  TikTok  ')).toBe('TikTok');
  });
});
