-- rls_auto_enable() is the project's event trigger function (not ours). It cannot do anything
-- useful when called through /rest/v1/rpc, but anon/authenticated should not be able to call it.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
