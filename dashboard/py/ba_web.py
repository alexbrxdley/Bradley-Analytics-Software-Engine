"""The website around the dashboard (when it runs on the website): who is signed in, and the accounts service's
public address and key -- handed over by the page with every run (docs/dashboard/index.html, pageContext)."""
import streamlit as st


def account():
    """{"access_token", "user_id"} of the signed-in website account, or None."""
    a = st._rt.context.get("auth") or None
    return a if a and a.get("access_token") and a.get("user_id") else None


def supabase():
    """{"url", "key"} of the website's accounts (Supabase; the public key), or None when accounts aren't set up."""
    s = st._rt.context.get("supabase") or {}
    return s if s.get("url") and s.get("key") else None


def origin():
    return st._rt.context.get("origin") or ""


def source():
    """The Sourced Data bar's pick shared by every dashboard window on the site ("NBA" or a profile's id), or None."""
    return st._rt.context.get("source") or None


def cached_profiles():
    """Your profiles as the page last saw them (kept by the website in this browser, for the same account): the Sourced
    Data bar shows them at once, even before your sign-in is ready."""
    c = st._rt.context.get("profiles") or {}
    return c.get("list") or [] if isinstance(c, dict) else []
