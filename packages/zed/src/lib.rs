//! Starts yuhwa-lsp for `.yuhwa` files. Lookup order:
//! 1. `lsp.yuhwa-lsp.binary` in the Zed settings
//! 2. `yuhwa-lsp` on the PATH
//! 3. `yuhwa-lsp` installed from npm into the extension's folder, run with Zed's Node

use std::fs;
use zed_extension_api::{self as zed, settings::LspSettings, LanguageServerId, Result};

const SERVER: &str = "yuhwa-lsp";
const PACKAGE: &str = "yuhwa-lsp";
const SCRIPT: &str = "node_modules/yuhwa-lsp/dist/node.js";

struct Yuhwa {
    /// npm was checked for an update in this session
    checked: bool,
}

impl Yuhwa {
    fn npm_script(&mut self, id: &LanguageServerId) -> Result<String> {
        let exists = fs::metadata(SCRIPT).is_ok_and(|m| m.is_file());
        if !self.checked || !exists {
            zed::set_language_server_installation_status(
                id,
                &zed::LanguageServerInstallationStatus::CheckingForUpdate,
            );
            let latest = zed::npm_package_latest_version(PACKAGE);
            let installed = zed::npm_package_installed_version(PACKAGE)?;
            match latest {
                Ok(latest) if !exists || installed.as_deref() != Some(latest.as_str()) => {
                    zed::set_language_server_installation_status(
                        id,
                        &zed::LanguageServerInstallationStatus::Downloading,
                    );
                    // an update that fails keeps the copy already installed
                    if let Err(e) = zed::npm_install_package(PACKAGE, &latest) {
                        if !exists {
                            return Err(e);
                        }
                    }
                }
                Err(e) if !exists => return Err(format!("could not find {PACKAGE} on npm: {e}")),
                _ => {}
            }
            zed::set_language_server_installation_status(
                id,
                &zed::LanguageServerInstallationStatus::None,
            );
            self.checked = true;
        }
        let dir = std::env::current_dir().map_err(|e| e.to_string())?;
        Ok(dir.join(SCRIPT).to_string_lossy().into_owned())
    }
}

impl zed::Extension for Yuhwa {
    fn new() -> Self {
        Yuhwa { checked: false }
    }

    fn language_server_command(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        let binary = LspSettings::for_worktree(SERVER, worktree)
            .ok()
            .and_then(|s| s.binary);
        let args = binary
            .as_ref()
            .and_then(|b| b.arguments.clone())
            .unwrap_or_else(|| vec!["--stdio".into()]);

        if let Some(path) = binary.and_then(|b| b.path) {
            return Ok(zed::Command { command: path, args, env: worktree.shell_env() });
        }
        if let Some(path) = worktree.which(SERVER) {
            return Ok(zed::Command { command: path, args, env: worktree.shell_env() });
        }
        let script = self.npm_script(id)?;
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: std::iter::once(script).chain(args).collect(),
            env: Default::default(),
        })
    }
}

zed::register_extension!(Yuhwa);
