import { Link } from 'react-router-dom'
export function NotFound() {
  return <div className="wrap page center"><h1 className="serif">Page not found</h1><Link to="/" className="btn btn-dark">Go home</Link></div>
}
