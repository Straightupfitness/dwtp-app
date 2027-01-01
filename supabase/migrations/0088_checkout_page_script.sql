-- December 31 (Michael): each personal page keeps the script for its video, so he can record it in the teleprompter
-- (Coach → Videos → Record → Personal pages) and it lands on the page.
alter table public.checkout_pages add column if not exists script text;
