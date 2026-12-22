use std::process::Command;

#[cfg(windows)]
use std::ffi::{OsStr, OsString};
#[cfg(windows)]
use std::os::windows::ffi::{OsStrExt, OsStringExt};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use windows_sys::Win32::Foundation::CloseHandle;
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
#[cfg(windows)]
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
#[cfg(windows)]
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn run_powershell(script: &str) -> Option<String> {
    let mut command = Command::new("powershell.exe");
    // Force UTF-8 output so Chinese file names survive redirected stdout.
    let wrapped = format!("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; {script}");
    command.args(["-NoProfile", "-NonInteractive", "-Command", &wrapped]);
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    Some(text.trim_start_matches('\u{feff}').trim().to_string())
}

#[cfg(windows)]
fn to_wide(text: &str) -> Vec<u16> {
    OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn from_wide(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|&value| value == 0).unwrap_or(buffer.len());
    OsString::from_wide(&buffer[..end]).to_string_lossy().to_string()
}

#[cfg(windows)]
fn snapshot_processes() -> Option<Vec<(u32, String)>> {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot as isize == -1 {
            return None;
        }
        let mut processes = Vec::new();
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok = Process32FirstW(snapshot, &mut entry) != 0;
        while ok {
            processes.push((entry.th32ProcessID, from_wide(&entry.szExeFile)));
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            ok = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        Some(processes)
    }
}

#[cfg(windows)]
fn process_image_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buffer = vec![0u16; 32768];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size) != 0;
        CloseHandle(handle);
        if !ok || size == 0 {
            return None;
        }
        Some(from_wide(&buffer[..size as usize]))
    }
}

fn normalize_windows_path(path: &str) -> String {
    path.replace('/', "\\").to_lowercase()
}

/// Whether any Bilibili desktop client process is running (A mode needs a fresh start).
pub fn is_any_client_running() -> bool {
    #[cfg(windows)]
    {
        let Some(processes) = snapshot_processes() else {
            return false;
        };
        processes.iter().any(|(_, name)| {
            let lower = name.to_lowercase();
            lower == "哔哩哔哩.exe" || lower == "bilibili.exe"
        })
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Whether an executable with this exact path is currently running.
pub fn is_exe_running(exe_path: &str) -> bool {
    #[cfg(windows)]
    {
        let target = normalize_windows_path(exe_path);
        let target_name = target.rsplit('\\').next().unwrap_or("").to_string();
        let Some(processes) = snapshot_processes() else {
            return false;
        };
        for (pid, name) in processes {
            if name.to_lowercase() != target_name {
                continue;
            }
            if let Some(image) = process_image_path(pid) {
                if normalize_windows_path(&image) == target {
                    return true;
                }
            }
        }
        false
    }
    #[cfg(not(windows))]
    {
        let _ = exe_path;
        false
    }
}

pub fn read_exe_version(exe_path: &str) -> Option<String> {
    #[cfg(windows)]
    {
        let wide = to_wide(exe_path);
        unsafe {
            let mut handle = 0u32;
            let size = GetFileVersionInfoSizeW(wide.as_ptr(), &mut handle);
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(wide.as_ptr(), 0, size, data.as_mut_ptr() as *mut _) == 0 {
                return None;
            }
            let sub = to_wide("\\");
            let mut info_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let mut info_len: u32 = 0;
            if VerQueryValueW(
                data.as_ptr() as *const _,
                sub.as_ptr(),
                &mut info_ptr,
                &mut info_len,
            ) == 0
                || info_ptr.is_null()
                || info_len < 16
            {
                return None;
            }
            let values = info_ptr as *const u32;
            let ms = *values.add(2);
            let ls = *values.add(3);
            Some(format!(
                "{}.{}.{}.{}",
                ms >> 16,
                ms & 0xffff,
                ls >> 16,
                ls & 0xffff
            ))
        }
    }
    #[cfg(not(windows))]
    {
        let _ = exe_path;
        None
    }
}
