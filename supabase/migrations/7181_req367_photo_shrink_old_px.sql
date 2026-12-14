-- 7181 (REQ-367, decided Dec 14): the second shrink of listing photo originals after photo_shrink_old_days (90) is
-- 1600 px on the long side. It still fills a 1440 px desktop page and a phone at 3x, and it ends the bucket growth from
-- old originals. An Admin can change it in Program settings, Listings.
update program_settings set photo_shrink_old_px = 1600 where photo_shrink_old_px is null;
