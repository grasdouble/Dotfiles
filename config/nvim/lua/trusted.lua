-- Projects whose own code Neovim may run without asking: ESLint and its configuration,
-- Cargo build scripts and proc macros, and formatters started on save.
local roots = {
  '~/Developments/Grasdouble',
  '~/Developments/smouillour',
}

-- Resolves symlinks. A path that does not exist yet resolves to its nearest existing parent.
local function real_path(path)
  path = vim.fs.normalize(path)
  while true do
    local resolved = vim.uv.fs_realpath(path)
    if resolved then return resolved end
    -- A dangling link can point anywhere.
    if vim.uv.fs_lstat(path) then return nil end
    local parent = vim.fs.dirname(path)
    if parent == path then return nil end
    path = parent
  end
end

--- Whether an absolute path is one of the trusted roots or inside one.
return function(path)
  -- Unnamed buffers and URLs such as fugitive:// are not files.
  if not path or path:sub(1, 1) ~= '/' then return false end
  local resolved = real_path(path)
  if not resolved then return false end
  for _, root in ipairs(roots) do
    local real_root = vim.uv.fs_realpath(vim.fs.normalize(root))
    if real_root and (resolved == real_root or vim.startswith(resolved, real_root .. '/')) then return true end
  end
  return false
end
