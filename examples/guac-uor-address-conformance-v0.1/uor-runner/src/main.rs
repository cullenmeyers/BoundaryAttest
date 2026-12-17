use std::{env, fs, process};

use uor_addr::json::address_sha256;

fn main() {
    let mut saw_input = false;

    for path in env::args().skip(1) {
        saw_input = true;
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) => {
                eprintln!("failed to read {path}: {error}");
                process::exit(3);
            }
        };

        match address_sha256(&bytes) {
            Ok(outcome) => println!("{path}\t{}", outcome.address),
            Err(_) => println!("{path}\tREJECT"),
        }
    }

    if !saw_input {
        eprintln!("usage: uor-fixture <input>...");
        process::exit(2);
    }
}
