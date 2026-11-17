import { pluralizeCount } from '@/domain/arabicPlural';
import { strings } from '@/ui/strings.ar';

/**
 * v6.5.3 — قواعد العدد والتمييز: the count labels the user actually reads
 * (folder cards, vault cards, watch stats) must follow Arabic number rules
 * instead of the old naive «N فيديو» glue.
 */
describe('pluralizeCount (Arabic counted-noun rules)', () => {
  describe('فيديو — folder/library counts', () => {
    const forms = strings.videosCountForms;

    it('1 → «فيديو واحد» (singular, no digit)', () => {
      expect(pluralizeCount(1, forms)).toBe('فيديو واحد');
    });

    it('2 → «فيديوهان» (dual, no digit)', () => {
      expect(pluralizeCount(2, forms)).toBe('فيديوهان');
    });

    it('3..10 → number + plural', () => {
      expect(pluralizeCount(3, forms)).toBe('3 فيديوهات');
      expect(pluralizeCount(10, forms)).toBe('10 فيديوهات');
    });

    it('0, 11, 100 → number + singular', () => {
      expect(pluralizeCount(0, forms)).toBe('0 فيديو');
      expect(pluralizeCount(11, forms)).toBe('11 فيديو');
      expect(pluralizeCount(100, forms)).toBe('100 فيديو');
      expect(pluralizeCount(265, forms)).toBe('265 فيديو');
    });
  });

  describe('صورة — vault images card', () => {
    const forms = strings.imagesCountForms;

    it('follows the same rules', () => {
      expect(pluralizeCount(1, forms)).toBe('صورة واحدة');
      expect(pluralizeCount(2, forms)).toBe('صورتان');
      expect(pluralizeCount(10, forms)).toBe('10 صور');
      expect(pluralizeCount(11, forms)).toBe('11 صورة');
    });
  });

  describe('ملف — vault files card', () => {
    it('follows the same rules', () => {
      expect(pluralizeCount(1, strings.filesCountForms)).toBe('ملف واحد');
      expect(pluralizeCount(2, strings.filesCountForms)).toBe('ملفان');
      expect(pluralizeCount(5, strings.filesCountForms)).toBe('5 ملفات');
    });
  });

  describe('مرات التشغيل — watch stats plays', () => {
    const forms = strings.playsCountForms;

    it('8 and 10 → «N مرات تشغيل» (the reported defect)', () => {
      expect(pluralizeCount(8, forms)).toBe('8 مرات تشغيل');
      expect(pluralizeCount(10, forms)).toBe('10 مرات تشغيل');
    });

    it('1, 2 and 11+ keep grammar', () => {
      expect(pluralizeCount(1, forms)).toBe('مرة تشغيل واحدة');
      expect(pluralizeCount(2, forms)).toBe('مرتا تشغيل');
      expect(pluralizeCount(11, forms)).toBe('11 مرة تشغيل');
    });
  });

  describe('تعليقات — comments counts', () => {
    it('follows the same rules', () => {
      expect(pluralizeCount(1, strings.commentsCountForms)).toBe('تعليق واحد');
      expect(pluralizeCount(3, strings.commentsCountForms)).toBe('3 تعليقات');
      expect(pluralizeCount(15, strings.commentsCountForms)).toBe('15 تعليق');
    });
  });
});
