---
title: "Multi-tenant mode"
description: "Host many churches on one server."
---

# Multi-tenant mode

Most people run ChurchScreens for **one church**, and should leave this alone. Multi-tenant mode is for a denomination, a network of churches, or a company that runs ChurchScreens for others: one server, many separate churches.

Each church (an *organization*) has its own slides, screens, schedules, people and settings, and cannot see anyone else's.

## Turn it on

```bash
SELF_HOSTED=false
ALLOW_SIGNUP=true
INSTANCE_ADMIN_EMAILS=you@example.org
```

Restart the server. Compared with self-hosted mode:

| | Self-hosted (default) | Multi-tenant |
|---|---|---|
| Churches | Exactly one, created in the first-run setup | Any number |
| Sign-up | Closed after setup; invitation only | Open: anyone can create a church (switch off with `ALLOW_SIGNUP=false`) |
| People | One account per person | One account can belong to several churches, with a switcher |
| Web addresses | No church in the path | The church is in the address: `/o/<church>/…` |
| Instance console | Not shown | **Instance** page for instance admins |

Data is the same in both modes, so a self-hosted install can switch to multi-tenant later without a migration. The reverse is refused: a self-hosted server **will not start** if its database holds more than one church. It stops with a clear error rather than hiding data.

## Instance admins

People whose email is in `INSTANCE_ADMIN_EMAILS` get an **Instance** page listing every church with its members, screens and storage. For each church an instance admin can:

* set a **Storage limit (GB)** and a **screen limit** (empty means no limit);
* **Suspend** a church, which blocks access without deleting anything, and re-activate it later.

The instance page shows counts and sizes, not slides: instance admins manage the server, not each church's content.

## Creating and joining churches

* Anyone can create a church from the sign-up page (if `ALLOW_SIGNUP` is on). They become its owner.
* An existing user can create another church under **Your account → Your churches**.
* People join a church by **invitation**, exactly as in self-hosted mode. The same email can belong to many churches.

## Keep in mind

* Everyone shares one set of server resources. Use storage and screen limits to keep one church from filling the disk.
* Email is sent from the one configured sender. See [Email](/self-hosting/email).
* Mac players pair to a screen in a specific church; one server can serve all of them.
* Back up the whole server as usual; churches are not backed up separately. See [Backups](/self-hosting/backups).
