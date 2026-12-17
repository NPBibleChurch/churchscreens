#!/usr/bin/env bash
# Demo helper: keep the seeded Lobby and Fellowship Hall screens "online" in the dev database.
# Usage: tools/keepalive.sh [container] [db]   (Ctrl-C to stop)
C=${1:-churchscreens-dev-mongo}; DB=${2:-churchscreens-dev}
while true; do
  docker exec "$C" mongosh --quiet "$DB" --eval 'db.screens.updateMany({name:{$in:["Lobby","Fellowship Hall"]}},{$set:{lastSeen:new Date(),status:"online"}})' >/dev/null 2>&1
  sleep 20
done
