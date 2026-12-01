-- Store each search in the user's own time zone as well.
-- created_at stays the absolute UTC timestamp; these two columns record the
-- user's IANA zone (e.g. Asia/Ho_Chi_Minh) and their local wall-clock time.
ALTER TABLE public.search_history
ADD COLUMN IF NOT EXISTS user_timezone TEXT,
ADD COLUMN IF NOT EXISTS created_at_local TIMESTAMP;
