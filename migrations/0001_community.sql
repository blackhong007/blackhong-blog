CREATE TABLE visits(path TEXT PRIMARY KEY, views INTEGER NOT NULL);
CREATE TABLE visitors(id TEXT PRIMARY KEY);
CREATE TABLE limits(bucket TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits INTEGER NOT NULL);
CREATE INDEX expired ON limits(expires);
CREATE TABLE bans(visitor TEXT PRIMARY KEY);
CREATE TABLE comments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL, visitor TEXT NOT NULL, author INTEGER NOT NULL,
  parent INTEGER REFERENCES comments(id), body TEXT NOT NULL,
  pinned INTEGER DEFAULT 0, deleted INTEGER DEFAULT 0,
  created INTEGER DEFAULT (unixepoch()),
  email TEXT, token TEXT UNIQUE, confirmed INTEGER DEFAULT 0
);
CREATE INDEX discussion ON comments(path,id);
CREATE TABLE photos(id INTEGER PRIMARY KEY REFERENCES comments(id), jpeg BLOB NOT NULL);
CREATE TABLE votes(
  path TEXT NOT NULL, target INTEGER NOT NULL, visitor TEXT NOT NULL,
  value INTEGER NOT NULL CHECK(value IN (-1,1)),
  PRIMARY KEY(path,target,visitor)
);
