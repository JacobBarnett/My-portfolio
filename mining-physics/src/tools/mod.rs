//! The agent facing tool layer.
//!
//! One entry point, `call_tool(name, input_json)`, so the browser needs a single
//! generic dispatcher rather than a binding per tool. Everything returns a JSON
//! string, including failures, because the agent is supposed to read an error
//! and replan rather than see an exception.

pub mod api;
pub mod data;
pub mod physics;

use serde_json::json;

/// Every tool the agent can call, in the order they are usually needed.
pub const TOOL_NAMES: [&str; 10] = [
    "get_assumptions",
    "list_ships",
    "search_asteroids",
    "get_asteroid_details",
    "calculate_transfer",
    "estimate_mining",
    "estimate_profit",
    "check_ship",
    "compare_candidates",
    "simulate_mission",
];

/// Dispatch by name. An unknown name is an error value, not a panic.
pub fn call(name: &str, input_json: &str) -> String {
    let out = match name {
        "get_assumptions" => api::get_assumptions(input_json),
        "list_ships" => api::list_ships(input_json),
        "search_asteroids" => api::search_asteroids(input_json),
        "get_asteroid_details" => api::get_asteroid_details(input_json),
        "calculate_transfer" => api::calculate_transfer(input_json),
        "estimate_mining" => api::estimate_mining(input_json),
        "estimate_profit" => api::estimate_profit(input_json),
        "check_ship" => api::check_ship(input_json),
        "compare_candidates" => api::compare_candidates(input_json),
        "simulate_mission" => api::simulate_mission(input_json),
        other => json!({
            "error": "unknown_tool",
            "requested": other,
            "available": TOOL_NAMES,
            "hint": "Call one of the listed tools."
        }),
    };
    out.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn call_json(name: &str, input: &str) -> Value {
        serde_json::from_str(&call(name, input)).expect("every tool returns valid JSON")
    }

    #[test]
    fn every_tool_returns_valid_json_for_empty_input() {
        for name in TOOL_NAMES {
            let v = call_json(name, "");
            assert!(v.is_object(), "{name} did not return an object");
        }
    }

    #[test]
    fn every_tool_returns_an_error_object_for_junk_input() {
        for name in TOOL_NAMES {
            let v = call_json(name, "{not json");
            if name == "get_assumptions" || name == "list_ships" {
                continue; // these take no input
            }
            assert_eq!(v["error"], "invalid_json", "{name} accepted junk");
        }
    }

    #[test]
    fn unknown_tool_is_an_error_value() {
        let v = call_json("launch_the_missiles", "{}");
        assert_eq!(v["error"], "unknown_tool");
        assert!(v["available"].is_array());
    }

    #[test]
    fn search_filters_by_delta_v() {
        let v = call_json("search_asteroids", r#"{"max_delta_v_km_s":5.0,"limit":50}"#);
        let rows = v["asteroids"].as_array().unwrap();
        assert!(!rows.is_empty());
        for r in rows {
            assert!(r["delta_v_km_s"].as_f64().unwrap() <= 5.0);
        }
    }

    #[test]
    fn search_for_water_returns_only_water_bearing_objects() {
        let v = call_json("search_asteroids", r#"{"composition":"water","limit":50}"#);
        let rows = v["asteroids"].as_array().unwrap();
        assert!(!rows.is_empty(), "no water bearing objects in the dataset");
        for r in rows {
            assert!(r["water_fraction"].as_f64().unwrap() > 0.05);
        }
    }

    #[test]
    fn search_results_are_sorted_by_delta_v() {
        let v = call_json("search_asteroids", r#"{"limit":50}"#);
        let rows = v["asteroids"].as_array().unwrap();
        let dvs: Vec<f64> = rows.iter().map(|r| r["delta_v_km_s"].as_f64().unwrap()).collect();
        let mut sorted = dvs.clone();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
        assert_eq!(dvs, sorted);
    }

    #[test]
    fn details_for_bennu_report_published_values() {
        let v = call_json("get_asteroid_details", r#"{"asteroid_id":"101955"}"#);
        assert_eq!(v["composition_source"], "spectral_taxonomy");
        assert!(v["delta_v_km_s"].as_f64().unwrap() > 0.0);
        assert!(v["estimated_mass_tons"].as_f64().unwrap() > 0.0);
    }

    #[test]
    fn unknown_ids_are_typed_errors_with_a_hint() {
        let v = call_json("get_asteroid_details", r#"{"asteroid_id":"deep-space-nine"}"#);
        assert_eq!(v["error"], "unknown_asteroid");
        assert!(v["hint"].is_string());

        let v = call_json(
            "calculate_transfer",
            r#"{"asteroid_id":"101955","ship_id":"millennium-falcon","payload_tons":10}"#,
        );
        assert_eq!(v["error"], "unknown_ship");
        assert!(v["available"].is_array());
    }

    #[test]
    fn a_chemical_freighter_cannot_bring_home_five_hundred_tons() {
        // The whole point of the ion stage. This is the error the agent has to
        // recover from in the demo.
        let v = call_json(
            "calculate_transfer",
            r#"{"asteroid_id":"101955","ship_id":"hauler-7","payload_tons":500}"#,
        );
        assert_eq!(v["error"], "insufficient_propellant");
        assert!(v["needed_tons"].as_f64().unwrap() > v["available_tons"].as_f64().unwrap());
        assert!(v["hint"].as_str().unwrap().contains("exhaust velocity"));
    }

    #[test]
    fn the_ion_stage_can() {
        let v = call_json(
            "calculate_transfer",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","payload_tons":500}"#,
        );
        assert_eq!(v["feasible"], true);
        assert!(v["propellant_tons"].as_f64().unwrap() < 120.0);
        assert!(v["propellant_return_tons"].as_f64().unwrap() > v["propellant_outbound_tons"].as_f64().unwrap());
    }

    #[test]
    fn an_absurd_tonnage_is_a_cargo_error_not_a_panic() {
        let v = call_json(
            "estimate_mining",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","target_tons":10000}"#,
        );
        assert_eq!(v["error"], "cargo_capacity_exceeded");
        assert_eq!(v["capacity_tons"], 2000.0);
    }

    #[test]
    fn negative_and_zero_tonnage_are_rejected() {
        for bad in ["-5", "0"] {
            let input = format!(
                r#"{{"asteroid_id":"101955","ship_id":"ion-drifter","target_tons":{bad}}}"#
            );
            let v = call_json("estimate_mining", &input);
            assert_eq!(v["error"], "invalid_value", "accepted target_tons {bad}");
        }
    }

    #[test]
    fn profit_goes_negative_when_the_ore_is_worthless() {
        // A stony object has no water, and water is what pays for the mission.
        let stony = data::asteroids()
            .into_iter()
            .find(|a| a.composition_class == "S")
            .expect("a stony object");
        let input = format!(
            r#"{{"asteroid_id":"{}","ship_id":"ion-drifter","tons":500}}"#,
            stony.id
        );
        let v = call_json("estimate_profit", &input);
        assert_eq!(v["profitable"], false);
        assert!(v["profit_usd"].as_f64().unwrap() < 0.0);
    }

    #[test]
    fn profit_is_positive_for_a_water_bearing_target() {
        let v = call_json(
            "estimate_profit",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        assert_eq!(v["profitable"], true);
        assert!(v["revenue_usd"].as_f64().unwrap() > v["cost_usd"].as_f64().unwrap());
    }

    #[test]
    fn revenue_and_cost_breakdowns_sum_to_their_totals() {
        let v = call_json(
            "estimate_profit",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        let rev: f64 = v["revenue_breakdown_usd"]
            .as_object()
            .unwrap()
            .values()
            .map(|x| x.as_f64().unwrap())
            .sum();
        let cost: f64 = v["cost_breakdown_usd"]
            .as_object()
            .unwrap()
            .values()
            .map(|x| x.as_f64().unwrap())
            .sum();
        assert!((rev - v["revenue_usd"].as_f64().unwrap()).abs() < 2.0, "revenue {rev}");
        assert!((cost - v["cost_usd"].as_f64().unwrap()).abs() < 2.0, "cost {cost}");
    }

    #[test]
    fn check_ship_names_the_binding_constraint() {
        let v = call_json(
            "check_ship",
            r#"{"asteroid_id":"101955","ship_id":"prospector-1","target_tons":500}"#,
        );
        assert_eq!(v["feasible"], false);
        assert_eq!(v["binding_constraint"], "cargo_capacity_tons");

        let v = call_json(
            "check_ship",
            r#"{"asteroid_id":"101955","ship_id":"hauler-7","target_tons":500}"#,
        );
        assert_eq!(v["feasible"], false);
        assert_eq!(v["binding_constraint"], "propellant_capacity_tons");

        let v = call_json(
            "check_ship",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","target_tons":500}"#,
        );
        assert_eq!(v["feasible"], true);
        assert_eq!(v["binding_constraint"], "none");
    }

    #[test]
    fn compare_candidates_agrees_with_the_single_asteroid_tools() {
        let cmp = call_json(
            "compare_candidates",
            r#"{"asteroid_ids":["101955","162173"],"ship_id":"ion-drifter","target_tons":500}"#,
        );
        let rows = cmp["candidates"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        for row in rows {
            let id = row["asteroid_id"].as_str().unwrap();
            let single = call_json(
                "estimate_profit",
                &format!(r#"{{"asteroid_id":"{id}","ship_id":"ion-drifter","tons":500}}"#),
            );
            assert_eq!(row["profit_usd"], single["profit_usd"], "{id} disagreed");
            assert_eq!(row["revenue_usd"], single["revenue_usd"], "{id} disagreed");
        }
        assert!(cmp["best_by_profit"].is_string());
    }

    #[test]
    fn compare_candidates_reports_bad_ids_per_row_without_failing_the_call() {
        let v = call_json(
            "compare_candidates",
            r#"{"asteroid_ids":["101955","not-a-rock"],"ship_id":"ion-drifter","target_tons":500}"#,
        );
        let rows = v["candidates"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1]["error"], "unknown_asteroid");
        assert!(v["best_by_profit"].is_string());
    }

    #[test]
    fn simulated_timeline_durations_sum_to_the_mission_length() {
        let v = call_json(
            "simulate_mission",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        let frames = v["timeline"].as_array().unwrap();
        let total: f64 = frames
            .iter()
            .map(|f| f["duration_days"].as_f64().unwrap())
            .sum();
        let mission = v["totals"]["mission_days"].as_f64().unwrap();
        assert!((total - mission).abs() < 0.05, "{total} vs {mission}");
    }

    #[test]
    fn simulated_totals_match_the_planned_totals() {
        // Step 4 shows planned against simulated and claims they agree. They
        // agree because both come from the same function.
        let sim = call_json(
            "simulate_mission",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        let profit = call_json(
            "estimate_profit",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        assert_eq!(sim["totals"]["profit_usd"], profit["profit_usd"]);
        assert_eq!(sim["totals"]["revenue_usd"], profit["revenue_usd"]);
        assert_eq!(sim["totals"]["mission_days"], profit["mission_days"]);
    }

    #[test]
    fn the_timeline_phases_are_the_ones_the_simulator_already_knows() {
        let v = call_json(
            "simulate_mission",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        let phases: Vec<&str> = v["timeline"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["phase"].as_str().unwrap())
            .collect();
        assert_eq!(
            phases,
            vec![
                "STANDBY",
                "TRANSIT",
                "APPROACH",
                "ANCHORING",
                "DRILLING",
                "EXTRACTING",
                "RETURNING",
                "COMPLETE"
            ]
        );
    }

    #[test]
    fn cargo_fills_up_and_propellant_drains_over_the_timeline() {
        let v = call_json(
            "simulate_mission",
            r#"{"asteroid_id":"101955","ship_id":"ion-drifter","tons":500}"#,
        );
        let frames = v["timeline"].as_array().unwrap();
        let cargo: Vec<f64> = frames.iter().map(|f| f["cargo_tons"].as_f64().unwrap()).collect();
        let fuel: Vec<f64> = frames
            .iter()
            .map(|f| f["propellant_tons_remaining"].as_f64().unwrap())
            .collect();
        assert!(cargo.windows(2).all(|w| w[1] >= w[0]), "cargo went down: {cargo:?}");
        assert!(fuel.windows(2).all(|w| w[1] <= w[0]), "propellant went up: {fuel:?}");
        assert_eq!(*cargo.last().unwrap(), 500.0);
        assert_eq!(*fuel.last().unwrap(), 0.0);
    }

    #[test]
    fn assumptions_expose_every_price_the_profit_model_uses() {
        let v = call_json("get_assumptions", "");
        let prices = &v["commodity_prices_usd_per_ton"];
        for key in ["water_in_orbit", "iron", "nickel", "cobalt", "platinum_group_metals"] {
            assert!(prices[key]["value"].is_number(), "{key} missing");
            assert!(prices[key]["source"].is_string(), "{key} has no source");
        }
    }

    #[test]
    fn the_fleet_covers_the_three_outcomes_the_demo_needs() {
        let v = call_json("list_ships", "");
        let ships = v["ships"].as_array().unwrap();
        assert_eq!(ships.len(), 3);
        assert!(ships.iter().any(|s| s["exhaust_velocity_m_s"].as_f64().unwrap() > 20000.0));
        assert!(ships.iter().any(|s| s["cargo_capacity_tons"].as_f64().unwrap() < 10.0));
    }
}
