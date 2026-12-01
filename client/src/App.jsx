import { useEffect, useState } from "react";
import "./App.css";

const API = "https://thats-a-wrap-kn2b.onrender.com/api";
const IMG = "https://image.tmdb.org/t/p/w500";

const LANGUAGES = [
  { label: "Tamil", value: "ta" },
  { label: "Telugu", value: "te" },
  { label: "Hindi", value: "hi" },
  { label: "Kannada", value: "kn" },
  { label: "Malayalam", value: "ml" },
  { label: "Mixed", value: "all" },
];

function poster(path) {
  return path ? `${IMG}${path}` : null;
}

function MovieCard({ movie, onClick, selected, disabled }) {
  return (
    <div
      className={`movie-card ${selected ? "selected" : ""} ${disabled ? "disabled" : ""}`}
      onClick={!disabled ? onClick : undefined}
    >
      {poster(movie.poster_path) ? (
        <img src={poster(movie.poster_path)} alt={movie.title} />
      ) : (
        <div className="poster-placeholder">🎬</div>
      )}

      <div className="movie-card-info">
        <h3>{movie.title}</h3>
        <p>{movie.release_date?.slice(0, 4) || "Release year unknown"}</p>
      </div>
    </div>
  );
}

export default function App() {
  const [language, setLanguage] = useState("ta");
  const [game, setGame] = useState(null);
  const [currentMovie, setCurrentMovie] = useState(null);

  const [people, setPeople] = useState([]);
  const [selectedPerson, setSelectedPerson] = useState(null);
  const [filmography, setFilmography] = useState([]);

  const [path, setPath] = useState([]);
  const [visitedMovies, setVisitedMovies] = useState([]);

  const [loading, setLoading] = useState(false);
  const [personLoading, setPersonLoading] = useState(false);
  const [error, setError] = useState("");

  const [searchPerson, setSearchPerson] = useState("");
  const [searchMovie, setSearchMovie] = useState("");

  const [won, setWon] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!game || won) return;

    const timer = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [game, won]);

  function formatTime(total) {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  async function loadCredits(movie) {
    setError("");
    setSelectedPerson(null);
    setFilmography([]);
    setSearchPerson("");
    setSearchMovie("");

    try {
      const response = await fetch(`${API}/movies/${movie.id}/credits`);

      if (!response.ok) {
        throw new Error("Could not load cast and crew.");
      }

      const data = await response.json();

      const prominentCast = (data.cast || []).filter(
        (person) => person.order !== undefined && person.order <= 15
      );

      const keyCrewJobs = [
        "Director",
        "Writer",
        "Screenplay",
        "Story",
        "Producer",
        "Executive Producer",
        "Original Music Composer",
        "Composer",
        "Music Director",
        "Director of Photography",
        "Cinematography",
        "Editor",
      ];

      const prominentCrew = (data.crew || []).filter((person) =>
        keyCrewJobs.includes(person.job)
      );

      const combined = [...prominentCast, ...prominentCrew];
      const unique = new Map();

      combined.forEach((person) => {
        if (!unique.has(person.id)) {
          unique.set(person.id, {
            ...person,
            creditTypes: [],
            roles: [],
          });
        }

        const entry = unique.get(person.id);

        if (person.character) {
          entry.roles.push(person.character);
        }

        if (person.job) {
          entry.roles.push(person.job);
        }

        const type = person.character ? "Cast" : "Crew";

        if (!entry.creditTypes.includes(type)) {
          entry.creditTypes.push(type);
        }
      });

      setPeople([...unique.values()]);
    } catch (err) {
      setPeople([]);
      setError(err.message || "Failed to load movie credits.");
    }
  }

  async function startGame() {
    setLoading(true);
    setError("");

    setGame(null);
    setCurrentMovie(null);
    setPeople([]);
    setSelectedPerson(null);
    setFilmography([]);
    setPath([]);
    setVisitedMovies([]);
    setWon(false);
    setSeconds(0);

    try {
      const response = await fetch(`${API}/game/new?language=${language}`);

      if (!response.ok) {
        throw new Error("Could not start a new game.");
      }

      const data = await response.json();

      setGame(data);
      setCurrentMovie(data.start);
      setVisitedMovies([data.start.id]);

      await loadCredits(data.start);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  async function choosePerson(person) {
    setSelectedPerson(person);
    setFilmography([]);
    setSearchMovie("");
    setPersonLoading(true);
    setError("");

    try {
      const response = await fetch(`${API}/person/${person.id}/movies`);

      if (!response.ok) {
        throw new Error("Could not load this person's movies.");
      }

      const data = await response.json();
      let movies = data.movies || [];

      if (language !== "all") {
        movies = movies.filter(
          (movie) => movie.original_language === language
        );
      }

      movies = movies.filter(
        (movie) => !visitedMovies.includes(movie.id)
      );

      setFilmography(movies);
    } catch (err) {
      setError(err.message || "Failed to load filmography.");
    } finally {
      setPersonLoading(false);
    }
  }

  async function chooseMovie(movie) {
    if (!currentMovie || !selectedPerson || won) return;

    const newStep = {
      from: currentMovie,
      person: selectedPerson,
      to: movie,
    };

    setPath((previous) => [...previous, newStep]);

    if (movie.id === game.target.id) {
      setCurrentMovie(movie);
      setVisitedMovies((previous) => [...previous, movie.id]);
      setWon(true);
      setPeople([]);
      setSelectedPerson(null);
      setFilmography([]);
      return;
    }

    setCurrentMovie(movie);
    setVisitedMovies((previous) => [...previous, movie.id]);

    await loadCredits(movie);
  }

  function changeLanguage(value) {
    setLanguage(value);
    setGame(null);
    setCurrentMovie(null);
    setPeople([]);
    setSelectedPerson(null);
    setFilmography([]);
    setPath([]);
    setVisitedMovies([]);
    setWon(false);
    setSeconds(0);
  }

  const filteredPeople = people.filter((person) =>
    person.name.toLowerCase().includes(searchPerson.toLowerCase())
  );

  const filteredMovies = filmography.filter((movie) =>
    movie.title.toLowerCase().includes(searchMovie.toLowerCase())
  );

  return (
    <div className="app">
      <header className="header">
        <div className="logo">🎬 THAT'S A WRAP!</div>
        <p className="tagline">Connect movies through the people behind them.</p>
      </header>

      <main>
        <section className="setup">
          <div className="setup-row">
            <label htmlFor="language">Language</label>

            <select
              id="language"
              value={language}
              onChange={(e) => changeLanguage(e.target.value)}
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.value} value={lang.value}>
                  {lang.label}
                </option>
              ))}
            </select>

            <button className="primary-button" onClick={startGame} disabled={loading}>
              {loading ? "Starting..." : game ? "New Game" : "Start Game"}
            </button>
          </div>
        </section>

        {error && <div className="error-message">{error}</div>}

        {game && (
          <>
            <section className="game-top">
              <div className="goal-card">
                <span className="goal-label">START MOVIE</span>
                <MovieCard movie={game.start} disabled />
              </div>

              <div className="goal-arrow">→</div>

              <div className="goal-card target-card">
                <span className="goal-label">TARGET MOVIE</span>
                <MovieCard movie={game.target} disabled />
              </div>
            </section>

            <section className="stats">
              <div className="stat">
                <span className="stat-label">MOVES</span>
                <strong>{path.length}</strong>
              </div>

              <div className="stat">
                <span className="stat-label">TIME</span>
                <strong>{formatTime(seconds)}</strong>
              </div>

              <div className="stat">
                <span className="stat-label">LANGUAGE</span>
                <strong>
                  {LANGUAGES.find((l) => l.value === language)?.label}
                </strong>
              </div>
            </section>

            {!won && currentMovie && (
              <section className="current-section">
                <h2>Current Movie</h2>

                <div className="current-movie">
                  <MovieCard movie={currentMovie} disabled />
                </div>

                <p className="instruction">
                  Choose any cast or crew member from this movie.
                </p>
              </section>
            )}

            {!won && (
              <section className="people-section">
                <div className="section-heading">
                  <h2>Cast & Crew</h2>
                  <span>{people.length} people</span>
                </div>

                <input
                  className="search-input"
                  placeholder="Search cast or crew..."
                  value={searchPerson}
                  onChange={(e) => setSearchPerson(e.target.value)}
                />

                <div className="people-grid">
                  {filteredPeople.map((person) => (
                    <button
                      key={person.id}
                      className={`person-card ${
                        selectedPerson?.id === person.id ? "active" : ""
                      }`}
                      onClick={() => choosePerson(person)}
                    >
                      {person.profile_path ? (
                        <img
                          src={`https://image.tmdb.org/t/p/w185${person.profile_path}`}
                          alt={person.name}
                        />
                      ) : (
                        <div className="profile-placeholder">👤</div>
                      )}

                      <div className="person-info">
                        <strong>{person.name}</strong>
                        <span>{person.creditTypes?.join(" / ")}</span>
                        <small>
                          {person.roles?.slice(0, 2).join(", ")}
                        </small>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {!won && selectedPerson && (
              <section className="filmography-section">
                <div className="section-heading">
                  <h2>Movies of {selectedPerson.name}</h2>
                  <span>{filmography.length} available</span>
                </div>

                <p className="instruction">
                  Click a movie to make it your next movie.
                </p>

                {personLoading ? (
                  <div className="loading">Loading filmography...</div>
                ) : (
                  <>
                    <input
                      className="search-input"
                      placeholder="Search movies..."
                      value={searchMovie}
                      onChange={(e) => setSearchMovie(e.target.value)}
                    />

                    {filteredMovies.length === 0 ? (
                      <p className="empty-message">
                        No movies available for this person with the selected
                        language, or all matching movies have already been used.
                      </p>
                    ) : (
                      <div className="movies-grid">
                        {filteredMovies.map((movie) => (
                          <MovieCard
                            key={movie.id}
                            movie={movie}
                            onClick={() => chooseMovie(movie)}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            <section className="path-section">
              <h2>Your Movie Path</h2>

              <div className="path-list">
                <div className="path-item">
                  <span className="path-number">START</span>
                  <strong>{game.start.title}</strong>
                </div>

                {path.map((step, index) => (
                  <div className="path-step" key={index}>
                    <div className="path-person">
                      ↓ <strong>{step.person.name}</strong> ↓
                    </div>

                    <div className="path-item">
                      <span className="path-number">{index + 1}</span>
                      <strong>{step.to.title}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {won && (
              <section className="win-screen">
                <div className="win-icon">🏆</div>
                <h2>YOU MADE IT!</h2>
                <p>You reached the target movie!</p>

                <div className="win-stats">
                  <div>
                    <span>Moves</span>
                    <strong>{path.length}</strong>
                  </div>
                  <div>
                    <span>Time</span>
                    <strong>{formatTime(seconds)}</strong>
                  </div>
                </div>

                <button className="primary-button" onClick={startGame}>
                  Play Again
                </button>
              </section>
            )}
          </>
        )}
      </main>

      <footer>
        <p>Powered by TMDB movie data</p>
      </footer>
    </div>
  );
}
