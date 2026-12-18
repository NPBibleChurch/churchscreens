---
title: "Sign in with Google"
description: "Let people at your church sign in with their Google Workspace account, with a role you choose."
---

# Sign in with Google

If your church uses Google Workspace, people can sign in with their work account instead of a password. Only accounts on your domain are allowed, and personal Gmail accounts are always refused.

## Set it up

Open **Settings**, then **Google sign-in**. Only owners and admins can.

1. In **Google Cloud Console**, open **APIs & Services**, then **OAuth consent screen**, and choose **Internal**. That limits it to your Workspace.
2. Open **Credentials**, create an **OAuth client ID** of type **Web application**, and paste the **redirect address** shown on the settings page into **Authorized redirect URIs**.
3. Paste the **Client ID** and **Client secret** into ChurchScreens.
4. Enter your **domain**, such as `yourchurch.org`, choose a role, and turn **Google sign-in** on.

A **Sign in with Google** button now appears on the sign-in page.

If you run the server yourself, you can set the client once for everyone with [`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`](/self-hosting/configuration). A church can still use its own client instead.

## Roles

**Role for new people** is the role anyone gets the first time they sign in with Google: Viewer, Editor or Admin. Owner is never offered. Change anyone's role later under **Members**.

* Someone who already has an account keeps the role they have. Signing in with Google never changes it.
* **Let anyone on the domain join** controls what happens to a stranger. On, their first sign-in creates an account. Off, only people who already have an account (for example from an invitation) can use Google.

## Require it

Turn on **Require Google sign-in** to make Google the only way in for everyone except owners.

* Passwords and emailed sign-in links stop working for everyone else, and the sign-in page shows only the Google button.
* Invitations are accepted by signing in with the invited Google account. The person gets the role they were invited with, even if **Let anyone on the domain join** is off.
* **Owners can still use a password**, through **Owner sign-in with a password** on the sign-in page. That way a problem with Google never locks the church out.
* Turn it off and everyone can use a password again. People who are already signed in stay signed in until they sign out, and API tokens are not affected.

## Good to know

* The person's email must be verified by Google and match your domain. Look-alike domains do not work.
* Google sign-in counts as the second step on its own, so it skips the authenticator code if someone has that turned on for their password.
* Turning it off stops the button working at once. People keep their accounts and can still use a password or an email sign-in link.
