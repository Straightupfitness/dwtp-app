-- January 1, 2027: Admin → Page images. Sales-page pictures live in the public program-videos bucket under site/,
-- served at app.straightupfitness.com/f/<name>. JPEG and MP4 already work; this adds PNG, WebP and GIF.
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct t)
  from unnest(coalesce(allowed_mime_types, '{}') || array['image/png', 'image/webp', 'image/gif']) as t
)
where id = 'program-videos';
